// notify() (src/notify/index.ts): the flag off = every type sent at once and nothing stored; the flag on = the rules;
// a channel that fails in any way = an outcome, one log line and one row without personal data. And the paths around
// it: new request, approval card, queue card, business events, the alerts of the api/*.js handlers.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlDriver } from '../../../shared/src/data/types';
import { BUSINESS_EVENT_TYPES } from '../../../shared/src/business/events';
import { sendOwnerNotice, setNoticeRouter } from '../../../../lib/notice.js';
import { ConfigMissingError } from '../../src/agents/config';
import { request } from '../../src/agents/approval';
import { failureCard } from '../../src/agents/cards/failure';
import { openRun } from '../../src/agents/runs';
import { notifyNewRfq } from '../../src/data-plane/rfq-notify';
import type { OpsEnv } from '../../src/env';
import { announceEvent } from '../../src/notify/digest';
import { deliveryError, isTransient, notify, notifyVia, telegramTextChannel, type NotifyChannel } from '../../src/notify/index';
import { NOTICE_TYPES } from '../../src/notify/rules';
import { agentEventsConsumer, MAX_ATTEMPTS } from '../../src/queues/agent-events';
import type { AgentEventV1, BusinessEventMessageV1 } from '../../src/queues/messages';
import { agentBindings, agentPorts, FakeKV, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

const SECRET_TEXT = 'New request from Ada Example, ada@example.test, +49 170 000000';
const NIGHT = { quiet_from: '22:00', quiet_to: '07:00', time_zone: 'UTC' };
const ID = 'a1000000-0000-4000-8000-000000000001';

let kv: FakeKV;
let env: OpsEnv;
let ports: AgentTestPorts;
let lines: string[];

beforeEach(() => {
  kv = new FakeKV();
  env = opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace }), TELEGRAM_BOT_TOKEN: 'bot-token-value', TELEGRAM_CHAT_ID: '4242' });
  ports = agentPorts();
  lines = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
});
afterEach(() => {
  setNoticeRouter(null);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const digestOn = (value: Record<string, unknown> = {}) => kv.setJson('agent.daily_digest', { enabled: true, mode: 'assist', value, rev: 1 });
const log = () => ports.db.rows('notice_log');
const card = () => failureCard({ run_id: ID, agent: 'quote', step: 'load', error: 'db', site_origin: 'https://www.micronshub.eu' } as never);
/** Nothing of the message, the person or the bot in a log line or a row. */
function expectClean(): void {
  for (const text of [...lines, JSON.stringify(log())]) expect(withoutIds(text)).not.toMatch(/Ada|example\.test|\+49|bot-token-value|4242/);
}

describe('flag off: as before the rules', () => {
  it('sends every type at once, unknown ones too, and stores nothing', async () => {
    const types = [...BUSINESS_EVENT_TYPES, ...NOTICE_TYPES, 'something_new'];
    for (const type of types) expect((await notifyVia(env, ports, { type: type as never, content: { text: type } })).outcome, type).toBe('sent');
    expect(ports.telegram.texts.map((t) => t.text)).toEqual(types);
    expect(ports.db.calls).toEqual([]);
  });

  it('also when the flag is set off, unreadable or broken, whatever the quiet hours say', async () => {
    for (const set of [() => kv.setJson('agent.daily_digest', { enabled: false, mode: 'assist', value: { quiet_from: '00:00', quiet_to: '23:00' }, rev: 1 }), () => void kv.store.set('agent.daily_digest', '{"enabled":"yes"}'), () => void (kv.failWith = new Error('kv down'))]) {
      set();
      expect((await notifyVia(env, ports, { type: 'tender_found', content: { text: 'x' } })).outcome).toBe('sent');
    }
    expect(log()).toEqual([]);
  });

  it('passes a card and its button token on unchanged and answers the message id', async () => {
    const r = await notifyVia(env, ports, { type: 'approval_waiting', content: { card: card(), token: 'tok' } });
    expect(ports.telegram.cards).toEqual([{ message_id: r.message_id, card: card(), token: 'tok' }]);
  });
});

describe('flag on: the rules', () => {
  it('sends instant types, keeps the others for the digest, one row each', async () => {
    digestOn();
    expect((await notifyVia(env, ports, { type: 'hot_lead', content: { text: SECRET_TEXT } })).outcome).toBe('sent');
    expect((await notifyVia(env, ports, { type: 'tender_found', content: { text: SECRET_TEXT }, subject: { type: 'tender', id: ID } })).outcome).toBe('digest');
    expect((await notifyVia(env, ports, { type: 'something_new' as never, content: { text: SECRET_TEXT } })).outcome).toBe('digest');
    expect(ports.telegram.texts).toHaveLength(1);
    expect(log().map((r) => [r.notice_type, r.outcome, r.subject_id])).toEqual([['hot_lead', 'sent', null], ['tender_found', 'digest', ID], ['something_new', 'digest', null]]);
    expectClean();
  });

  it('holds instant types in the quiet hours, except failures', async () => {
    digestOn(NIGHT);
    ports.clock.now = () => new Date('2026-12-24T23:30:00Z');
    expect((await notifyVia(env, ports, { type: 'rfq_received', content: { text: 'x' } })).outcome).toBe('held');
    expect((await notifyVia(env, ports, { type: 'run_failed', content: { text: 'y' } })).outcome).toBe('sent');
    expect(ports.telegram.texts.map((t) => t.text)).toEqual(['y']);
  });

  it('the same key is one message', async () => {
    digestOn();
    const n = { type: 'quote_won', content: { text: 'x' }, key: 'event:1' } as const;
    expect([(await notifyVia(env, ports, n)).outcome, (await notifyVia(env, ports, n)).outcome]).toEqual(['sent', 'duplicate']);
    expect(ports.telegram.texts).toHaveLength(1);
  });

  it('a notice that cannot be stored goes out instead of getting lost', async () => {
    digestOn(NIGHT);
    ports.clock.now = () => new Date('2026-12-24T23:30:00Z');
    ports.db.insert = async () => { throw new Error(`insert failed ${SECRET_TEXT}`); };
    expect((await notifyVia(env, ports, { type: 'tender_found', content: { text: 'a' } })).outcome).toBe('sent');
    expect((await notifyVia(env, ports, { type: 'rfq_received', content: { text: 'b' } })).outcome).toBe('sent');
    expect(lines.some((l) => l.includes('notice not recorded'))).toBe(true);
    expectClean();
    // Without a database nothing can wait either.
    expect((await notify({ env, db: null, channel: { name: 't', send: async () => ({ ok: true, message_id: 1 }) } }, { type: 'tender_found', content: { text: 'c' } })).outcome).toBe('sent');
  });
});

describe('a channel that does not accept messages', () => {
  const failing: Array<[string, NotifyChannel['send'], string]> = [
    ['a refusal', async () => { throw new Error('telegram sendMessage: 401'); }, 'http_401'],
    ['no connection', async () => { throw new Error('telegram sendMessage: network error'); }, 'network'],
    ['missing set-up', async () => { throw new ConfigMissingError(['TELEGRAM_BOT_TOKEN']); }, 'not_configured'],
    ['an error with the whole message in it', async () => { throw new Error(`https://api.telegram.org/botbot-token-value ${SECRET_TEXT}`); }, 'error'],
  ];

  it.each(failing)('%s: outcome, one log line, one row, flag off and on', async (_name, send, error) => {
    for (const on of [false, true]) {
      if (on) digestOn();
      const r = await notify({ env, db: ports.db, channel: { name: 'telegram', send } }, { type: 'rfq_received', content: { text: SECRET_TEXT }, subject: { type: 'rfq', id: ID } });
      expect(r).toEqual({ outcome: 'failed', message_id: null, error });
    }
    expect(log().map((r) => [r.notice_type, r.outcome, r.error, r.subject_id])).toEqual([['rfq_received', 'failed', error, ID], ['rfq_received', 'failed', error, ID]]);
    expect(lines.filter((l) => l.includes('notice not delivered'))).toHaveLength(2);
    expectClean();
  });

  it('codes: a status or a word, and which of them another attempt can help', () => {
    expect(deliveryError('text')).toBe('error');
    expect(['network', 'http_429', 'http_502', 'http_401', 'http_400', 'not_configured', undefined].map(isTransient)).toEqual([true, true, true, false, false, false, false]);
  });

  it('the plain-text port', async () => {
    const seen: unknown[] = [];
    const port = (status: number | null, ok = false) => telegramTextChannel({ send: async (...a) => { seen.push(a); return { ok, status }; } });
    expect(await port(403).send({ text: 'a' })).toEqual({ ok: false, error: 'http_403' });
    expect(await port(null).send({ text: 'a', preview_off: true })).toEqual({ ok: false, error: 'no_answer' });
    expect(await port(200, true).send({ text: 'a' })).toEqual({ ok: true, message_id: null });
    expect(seen).toEqual([['a'], ['a', { disableWebPagePreview: true }], ['a']]);
  });
});

describe('new request from the form', () => {
  const row = { id: ID, rfq_number: 'RFQ-1', company_name: 'Ada Example', contact_email: null, parts_details: '[]' };
  const driver = { all: async () => ({ rows: [row], meta: {} }), batch: async () => [] } as unknown as SqlDriver;
  const mailer = { send: async () => ({ ok: true, provider_id: 'p' }), fetchMessageId: async () => null } as never;
  const run = (status: number, calls: string[] = []) =>
    notifyNewRfq({ env, driver, mailer, db: ports.db, fetch: (async (_u: unknown, init: RequestInit) => { calls.push(String(init.body)); return new Response('{}', { status }); }) as typeof fetch }, ID);

  it('flag off: the message as before; a refusal is recorded without a name', async () => {
    const calls: string[] = [];
    expect((await run(200, calls)).telegram).toBe('sent');
    expect(JSON.parse(calls[0])).toMatchObject({ chat_id: '4242', disable_web_page_preview: true });
    expect(log()).toEqual([]);
    expect((await run(401)).telegram).toBe('failed');
    expect(log()).toMatchObject([{ notice_type: 'rfq_received', outcome: 'failed', error: 'http_401', subject_type: 'rfq', subject_id: ID }]);
    expectClean();
  });

  it('flag on: sent once per request', async () => {
    digestOn();
    expect([(await run(200)).telegram, (await run(200)).telegram]).toEqual(['sent', 'duplicate']);
  });
});

describe('queue messages', () => {
  const deliver = async (body: AgentEventV1, attempts = 1) => {
    const m = { id: 'm', timestamp: new Date(), body, attempts, acked: 0, retried: 0, ack() { this.acked++; }, retry() { this.retried++; } };
    await agentEventsConsumer({ queue: 'agent-events', messages: [m], ackAll() {}, retryAll() {} } as never, env, {} as never, { ports });
    return m;
  };
  const notice: AgentEventV1 = { v: 1, type: 'card', card: card(), run_id: ID, notice: 'mail_notice' };

  it('a card: a passing failure is retried, the last one and a refusal are acked and recorded', async () => {
    ports.telegram.failNext(2);
    expect((await deliver(notice)).retried).toBe(1);
    expect(log()).toEqual([]);
    expect((await deliver(notice, MAX_ATTEMPTS)).acked).toBe(1);
    expect(log()).toMatchObject([{ notice_type: 'mail_notice', outcome: 'failed', error: 'http_502' }]);
    ports.telegram.sendCard = async () => { throw new Error('telegram sendMessage: 401'); };
    expect((await deliver(notice)).acked).toBe(1);
    expect(log()).toHaveLength(2);
  });

  it('a card with the flag on follows its rule', async () => {
    digestOn();
    await deliver(notice);
    await deliver({ ...notice, notice: 'service_problem' } as AgentEventV1);
    expect(ports.telegram.cards).toHaveLength(1);
    expect(log().map((r) => r.outcome)).toEqual(['digest', 'sent']);
  });

  const event = (type: string, event_id = 'e1000000-0000-4000-8000-000000000001') => ({ v: 1, type: 'business-event', event: type, event_id, subject_type: 'rfq', subject_id: ID }) as unknown as BusinessEventMessageV1;

  it('business events: silent while the flag is off; won orders once when on (calls: src/phone/announce.ts)', async () => {
    for (const type of BUSINESS_EVENT_TYPES) expect(await announceEvent(env, ports, event(type)), type).toBe('noted');
    expect(ports.telegram.texts).toEqual([]);
    digestOn();
    const results: Record<string, string> = {};
    for (const type of BUSINESS_EVENT_TYPES) results[type] = await announceEvent(env, ports, event(type, crypto.randomUUID()));
    expect(Object.entries(results).filter(([, r]) => r !== 'noted')).toEqual([['quote_won', 'sent']]);
    expect(ports.telegram.texts[0].text).toContain(`/dashboard/requests/${ID}`);
    expect(await announceEvent(env, ports, event('quote_won'))).toBe('sent');
    expect((await deliver(event('quote_won') as AgentEventV1)).acked).toBe(1);
    expect(ports.telegram.texts).toHaveLength(2);
    expect(await announceEvent(env, ports, event('quote_won', 'no-id'))).toBe('bad_input');
  });

  it('a won order survives a passing error: retried, sent once, one row', async () => {
    digestOn();
    ports.telegram.failNext(1);
    expect(await deliver(event('quote_won') as AgentEventV1)).toMatchObject({ acked: 0, retried: 1 });
    expect(log()).toEqual([]);
    expect(await deliver(event('quote_won') as AgentEventV1, 2)).toMatchObject({ acked: 1, retried: 0 });
    expect((await deliver(event('quote_won') as AgentEventV1, 3)).acked).toBe(1);
    expect(ports.telegram.texts).toHaveLength(1);
    expect(log()).toMatchObject([{ notice_type: 'quote_won', outcome: 'sent' }]);
  });

  it('the last attempt is acked and recorded; the same event delivered later is sent and takes over the row', async () => {
    digestOn();
    ports.telegram.failNext(1);
    expect((await deliver(event('quote_won') as AgentEventV1, MAX_ATTEMPTS)).acked).toBe(1);
    expect(log()).toMatchObject([{ outcome: 'failed', error: 'http_502' }]);
    expect((await deliver(event('quote_won') as AgentEventV1)).acked).toBe(1);
    expect(ports.telegram.texts).toHaveLength(1);
    expect(log()).toMatchObject([{ outcome: 'sent', error: null }]);
  });
});

describe('approval cards', () => {
  it('a card that is not delivered or held still waits in the dashboard, with its row', async () => {
    const failed = await openRun(ports.db, { agent: 'approval.test', trigger: 'queue', idempotency_key: 'k1', tenant_id: env.AGENT_TENANT_ID } as never);
    ports.telegram.failNext(1);
    const draft = () => ({ run_id: failed.run_id, card: { ...card(), kind: 'draft' as const, run_id: failed.run_id } });
    const waiting = () => ports.db.rows('agent_runs', ['id', 'eq', failed.run_id])[0];
    expect((await request(env, ports, draft())).telegram_message_id).toBeNull();
    expect(waiting()).toMatchObject({ status: 'waiting_human', output: { telegram_message_id: null } });
    expect(log()).toMatchObject([{ notice_type: 'approval_waiting', outcome: 'failed', subject_id: failed.run_id }]);
    digestOn({ quiet_from: '00:00', quiet_to: '23:59', time_zone: 'UTC' });
    ports.clock.now = () => new Date('2026-12-24T12:00:00Z');
    await request(env, ports, draft());
    expect(waiting()).toMatchObject({ status: 'waiting_human', output: { telegram_message_id: null } });
    expect(ports.telegram.cards).toEqual([]);
    expect(log().map((r) => r.outcome)).toEqual(['failed', 'held']);
  });
});

describe('the alerts of the api/*.js handlers (lib/notice.js)', () => {
  it('go to the router when one is installed; a router that throws stays quiet', async () => {
    const seen: string[][] = [];
    setNoticeRouter(async (type: string, text: string) => void seen.push([type, text]));
    await sendOwnerNotice('tender_found', 'x');
    expect(seen).toEqual([['tender_found', 'x']]);
    setNoticeRouter(async () => { throw new Error(SECRET_TEXT); });
    await sendOwnerNotice('tender_found', SECRET_TEXT);
    expect(lines).toEqual(['[notice] tender_found not delivered']);
  });

  it('without one: the request of before, and a failure logged by its status only', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'bot-token-value');
    vi.stubEnv('TELEGRAM_CHAT_ID', '4242');
    const calls: Array<[string, RequestInit]> = [];
    vi.stubGlobal('fetch', async (u: string, init: RequestInit) => { calls.push([u, init]); if (calls.length > 1) throw new TypeError(`fetch failed ${u}`); return new Response('{}', { status: 401 }); });
    await sendOwnerNotice('startup_found', 'x');
    await sendOwnerNotice('startup_found', 'x');
    expect(calls[0][0]).toBe('https://api.telegram.org/botbot-token-value/sendMessage');
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ chat_id: '4242', text: 'x', disable_web_page_preview: true });
    expect(lines).toEqual(['[notice] startup_found not delivered: 401', '[notice] startup_found not delivered']);
    expectClean();
  });
});
