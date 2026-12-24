// The daily digest and the message after the quiet hours (src/notify/digest.ts): counts and links without customer
// text, the window over failed digests, a failed delivery, the schedule job, held notices.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUSINESS_EVENT_TYPES } from '../../../shared/src/business/events';
import { runSchedule } from '../../src/cron/run-schedule';
import type { OpsEnv } from '../../src/env';
import { releaseHeld, renderDigest, RESEND_AFTER_MS, runDailyDigest, windowStart, type DigestFacts } from '../../src/notify/digest';
import { notifyVia } from '../../src/notify/index';
import { NOTICE_TYPES, ruleFor } from '../../src/notify/rules';
import { agentBindings, agentPorts, FakeKV, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const DUE = new Date('2026-12-24T16:30:00Z');
const hoursAgo = (h: number) => new Date(DUE.getTime() - h * 3_600_000).toISOString();

let kv: FakeKV;
let env: OpsEnv;
let ports: AgentTestPorts;
let waits: number[];

beforeEach(() => {
  kv = new FakeKV();
  env = opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace }) });
  ports = agentPorts();
  waits = [];
  ports.clock.now = () => DUE;
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const setFlag = (enabled: boolean, value: Record<string, unknown> = {}) => kv.setJson('agent.daily_digest', { enabled, mode: 'assist', value, rev: 1 });
let n = 0;
const uuid = () => `d0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const notice = (notice_type: string, outcome: string, created_at: string) => ({ id: uuid(), notice_type, channel: 'telegram', outcome, error: null, subject_type: null, subject_id: null, notice_key: uuid(), created_at });
const event = (type: string, created_at: string) => ({ id: uuid(), type, subject_type: 'rfq', subject_id: uuid(), payload: { note: 'Ada Example ada@example.test' }, created_at });
const agentRun = (o: Record<string, unknown>) => ({ id: uuid(), tenant_id: env.AGENT_TENANT_ID, agent: 'quote', trigger: 'cron', idempotency_key: uuid(), status: 'failed', output: null, started_at: hoursAgo(2), finished_at: hoursAgo(2), approval_token_sha256: null, ...o });
const facts = (o: Partial<DigestFacts> = {}): DigestFacts => ({ since: new Date(hoursAgo(24)), until: DUE, events: {}, waited: {}, undelivered: {}, failed_runs: {}, open_approvals: 0, held: {}, site: { person: {}, waiting: 0, fixed: 0 }, ...o });

function seedDay(): void {
  ports.db.seed('business_events', [event('rfq_received', hoursAgo(3)), event('rfq_received', hoursAgo(4)), event('quote_won', hoursAgo(5)), event('order_created', hoursAgo(5)), event('rfq_received', hoursAgo(30))]);
  ports.db.seed('notice_log', [notice('tender_found', 'digest', hoursAgo(6)), notice('tender_found', 'digest', hoursAgo(7)), notice('rfq_received', 'failed', hoursAgo(3)), notice('hot_lead', 'sent', hoursAgo(3)), notice('tender_found', 'digest', hoursAgo(40))]);
  ports.db.seed('agent_runs', [agentRun({}), agentRun({ error: 'Ada Example' }), agentRun({ agent: 'marketing.warmup' }), agentRun({ finished_at: hoursAgo(50) }), agentRun({ status: 'waiting_human', approval_token_sha256: 'h', finished_at: null }), agentRun({ status: 'waiting_human', finished_at: null })]);
}

describe('the text', () => {
  it('lists counts and links of the last day, in page order', async () => {
    seedDay();
    const counts = await runDailyDigest(env, ports);
    expect(counts).toEqual({ until_ms: DUE.getTime() - 60_000, events: 4, waited: 2, failed_runs: 3, undelivered: 1, open_approvals: 1 });
    expect(ports.telegram.texts).toHaveLength(1);
    expect(ports.telegram.texts[0].text).toBe([
      'Daily digest\n2026-12-23 16:29 UTC to 2026-12-24 16:29 UTC',
      'Waiting for your decision: 1\nhttps://www.micronshub.eu/dashboard/approvals',
      'New quote requests: 2\nOrders won: 1\nhttps://www.micronshub.eu/dashboard/requests',
      'Orders created: 1\nhttps://www.micronshub.eu/dashboard/orders',
      'Tenders that fit: 2\nhttps://www.micronshub.eu/dashboard/tenders',
      'Failed runs: 3 (quote 2, marketing.warmup 1)',
      'Messages that did not reach you: 1 (new quote requests 1)',
    ].join('\n\n'));
  });

  it('holds no customer text: only labels, numbers, dates, agent names and links', async () => {
    seedDay();
    await runDailyDigest(env, ports);
    expect(ports.telegram.texts[0].text).not.toMatch(/Ada|example\.test|@/);
    const reads = ports.db.calls.filter((c) => c.method === 'select').map((c) => JSON.stringify(c));
    expect(reads.join()).not.toMatch(/payload|"error"|subject_id/);
  });

  it('fits into one message with every type, and an unknown one is counted', () => {
    const all = Object.fromEntries([...BUSINESS_EVENT_TYPES, ...NOTICE_TYPES, 'x_one', 'x_two'].map((t) => [t, 123456]));
    const text = renderDigest(facts({ waited: all, undelivered: all, failed_runs: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 }, open_approvals: 3 }), 'https://www.micronshub.eu/');
    expect(text.length).toBeLessThanOrEqual(4096);
    for (const t of Object.keys(all)) expect(text).toContain(`${ruleFor(t).label}: `);
    expect(text).toContain('Other events: 246912');
    expect(text).toContain('Failed runs: 21 (f 6, e 5, d 4, c 3, b 2, others)');
    expect(text).not.toContain('eu//');
  });

  it('adds what the site audit found, and nothing without findings', () => {
    const text = renderDigest(facts({ site: { person: { h1: 2 }, waiting: 1, fixed: 0 } }), undefined);
    expect(text).toMatch(/\n\nSite check, needs a look: 2 \(pages without one main heading 2\)\nSite check, repaired at night: 1$/);
  });

  it('a quiet day still sends a line', () => {
    expect(renderDigest(facts(), undefined)).toMatch(/^Daily digest\n.*\n\nNothing new\.$/);
  });
});

describe('the window', () => {
  const done = (status: string, until: number, h: number) => agentRun({ agent: 'daily_digest', status, output: { until_ms: until }, started_at: hoursAgo(h), finished_at: hoursAgo(h) });

  it('starts at the last digest that arrived, a failed one is covered again, at most 7 days', async () => {
    expect((await windowStart(ports.db, DUE)).toISOString()).toBe(new Date(hoursAgo(24)).toISOString());
    ports.db.seed('agent_runs', [done('succeeded', Date.parse(hoursAgo(48)), 48), done('failed', Date.parse(hoursAgo(24)), 24)]);
    expect((await windowStart(ports.db, DUE)).toISOString()).toBe(new Date(hoursAgo(48)).toISOString());
    ports.db.tables.agent_runs = [];
    ports.db.seed('agent_runs', [done('succeeded', Date.parse(hoursAgo(24 * 20)), 24 * 20)]);
    expect((await windowStart(ports.db, DUE)).toISOString()).toBe(new Date(hoursAgo(24 * 7)).toISOString());
  });
});

describe('the job', () => {
  const tick = () => runSchedule(env, DUE.getTime(), { ports, memo: new Set(), sleep: async (ms) => void waits.push(ms) });
  const outcome = async () => (await tick()).fired.find((f) => f.job === 'daily-digest')?.outcome;
  const run = () => ports.db.rows('agent_runs', ['agent', 'eq', 'daily_digest'])[0];

  it('does nothing while the flag is off', async () => {
    expect(await outcome()).toBe('flag_off');
    expect(ports.telegram.texts).toEqual([]);
    expect(ports.db.calls).toEqual([]);
  });

  it('sends once a day at 16:30 UTC and keeps its counts', async () => {
    setFlag(true, { quiet_from: '00:00', quiet_to: '23:00', time_zone: 'UTC' });
    await outcome();
    await outcome();
    expect(ports.telegram.texts).toHaveLength(1);
    expect(run()).toMatchObject({ status: 'succeeded', idempotency_key: 'daily_digest:2026-12-24', output: { events: 0, until_ms: DUE.getTime() - 60_000 } });
  });

  it('a passing error is not the end of the day: sent again after a short wait, no row for the first try', async () => {
    setFlag(true);
    ports.telegram.failNext(2);
    await outcome();
    expect(waits).toEqual([...RESEND_AFTER_MS]);
    expect(ports.telegram.texts).toHaveLength(1);
    expect(run()).toMatchObject({ status: 'succeeded' });
    expect(ports.db.rows('notice_log', ['notice_type', 'eq', 'summary'])).toMatchObject([{ outcome: 'sent' }]);
  });

  it('a refusal is not repeated', async () => {
    setFlag(true);
    ports.telegram.sendText = async () => { throw new Error('telegram sendMessage: 401'); };
    await outcome();
    expect(waits).toEqual([]);
    expect(run()).toMatchObject({ status: 'failed', error: 'digest_not_delivered' });
  });

  it('not delivered: the run fails with its counts, the row says why, nothing is thrown', async () => {
    setFlag(true);
    seedDay();
    ports.telegram.failNext(3);
    await outcome();
    expect(run()).toMatchObject({ status: 'failed', error: 'digest_not_delivered', output: { events: 4, undelivered: 1 } });
    expect(ports.db.rows('notice_log', ['notice_type', 'eq', 'summary'])).toMatchObject([{ outcome: 'failed', error: 'http_502' }]);
  });
});

describe('after the quiet hours', () => {
  const NIGHT = { quiet_from: '22:00', quiet_to: '07:00', time_zone: 'UTC' };
  const night = new Date('2026-12-24T23:00:00Z');
  const morning = new Date('2026-12-25T07:00:00Z');
  async function hold(): Promise<void> {
    setFlag(true, NIGHT);
    ports.clock.now = () => night;
    for (const type of ['rfq_received', 'approval_waiting', 'approval_waiting'] as const) await notifyVia(env, ports, { type, content: { text: 'Ada Example' } });
    expect(ports.telegram.texts).toEqual([]);
  }

  it('one message names what was held, once', async () => {
    await hold();
    expect(await releaseHeld(env, ports, new Date('2026-12-25T06:50:00Z'))).toBe(0);
    ports.clock.now = () => morning;
    expect(await releaseHeld(env, ports, morning)).toBe(3);
    expect(await releaseHeld(env, ports, morning)).toBe(0);
    expect(ports.telegram.texts.map((t) => t.text)).toEqual(['During your quiet hours\n\nNew quote requests: 1\nhttps://www.micronshub.eu/dashboard/requests\n\nNew approvals: 2\nhttps://www.micronshub.eu/dashboard/approvals']);
  });

  it('goes out as well when the digest is switched off in the meantime', async () => {
    await hold();
    setFlag(false, NIGHT);
    expect(await releaseHeld(env, ports, new Date(night.getTime() + 120_000))).toBe(3);
    expect(ports.telegram.texts).toHaveLength(1);
  });

  const outcomes = () => ports.db.rows('notice_log').map((r) => [r.notice_type, r.outcome]);

  it('a passing error leaves them held for the next tick', async () => {
    await hold();
    ports.clock.now = () => morning;
    ports.telegram.failNext(1);
    expect(await releaseHeld(env, ports, morning)).toBe(0);
    expect(outcomes().every(([, o]) => o === 'held')).toBe(true);
    expect(await releaseHeld(env, ports, new Date(morning.getTime() + 600_000))).toBe(3);
    expect(ports.telegram.texts).toHaveLength(1);
    expect(outcomes().every(([, o]) => o === 'sent')).toBe(true);
  });

  it('for an hour after the quiet hours; then, and after a refusal, the digest counts them', async () => {
    await hold();
    const late = new Date(morning.getTime() + 3_600_000);
    ports.clock.now = () => late;
    ports.telegram.failNext(1);
    expect(await releaseHeld(env, ports, late)).toBe(3);
    expect(await releaseHeld(env, ports, late)).toBe(0);
    expect(ports.db.rows('notice_log', ['outcome', 'eq', 'failed'])).toHaveLength(4);
    ports.db.tables.notice_log = [];
    await hold();
    ports.clock.now = () => morning;
    ports.telegram.sendText = async () => { throw new Error('telegram sendMessage: 403'); };
    expect(await releaseHeld(env, ports, morning)).toBe(3);
    expect(ports.db.rows('notice_log', ['outcome', 'eq', 'failed'])).toMatchObject(Array(4).fill({ error: 'http_403' }));
  });

  it('with the digest switched off a passing error keeps them for a day', async () => {
    await hold();
    setFlag(false, NIGHT);
    ports.telegram.failNext(2);
    expect(await releaseHeld(env, ports, new Date(night.getTime() + 3 * 3_600_000))).toBe(0);
    expect(await releaseHeld(env, ports, new Date(night.getTime() + 25 * 3_600_000))).toBe(3);
  });

  it('held before the digest and lost after it: named as held in that digest, as not delivered in the next', async () => {
    setFlag(true, { quiet_from: '18:00', quiet_to: '08:00', time_zone: 'Europe/Athens' });
    ports.clock.now = () => new Date('2026-12-24T16:10:00Z');
    await notifyVia(env, ports, { type: 'hot_lead', content: { text: 'Ada Example' } });
    await runSchedule(env, DUE.getTime(), { ports: Object.assign(ports, { clock: { now: () => DUE } }), memo: new Set() });
    expect(ports.telegram.texts[0].text).toContain('Held until your quiet hours end: 1 (leads with a high score 1)');
    const after = new Date('2026-12-25T07:00:00Z');
    ports.clock.now = () => after;
    ports.telegram.failNext(1);
    expect(await releaseHeld(env, ports, after)).toBe(1);
    ports.clock.now = () => new Date('2026-12-25T16:30:00Z');
    await runDailyDigest(env, ports);
    expect(ports.telegram.texts[1].text).toContain('leads with a high score 1');
    expect(ports.telegram.texts[1].text).not.toContain('Held until');
  });
});
