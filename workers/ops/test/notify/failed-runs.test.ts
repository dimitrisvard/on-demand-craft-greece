// announceFailedRuns() (src/notify/failed-runs.ts) over the real engine and the migrated schema: a run closed 'failed'
// without a message of its own is named once, one with its own message is not, a job that starts again by itself is
// named once a day, a passing error is tried again. And the row of a repeated notice key in the same database.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { closeRun, EMPTY_USAGE, openRun, type OpenRun } from '../../src/agents/runs';
import { dispatcherTick } from '../../src/cron/dispatcher';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import type { OpsEnv } from '../../src/env';
import { announceFailedRuns } from '../../src/notify/failed-runs';
import { notifyText, notifyVia } from '../../src/notify/index';
import type { Ports } from '../../src/ports/index';
import { failInboundReply } from '../../src/replies/inbound';
import { agentBindings, agentPorts, FakeKV, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const MIN = 60_000;
let sqlite: SqliteD1;
let kv: FakeKV;
let env: OpsEnv;
let db: Db;
let ports: AgentTestPorts;
let tg: AgentTestPorts['telegram'];
let start: number;

beforeEach(() => {
  start = Date.now();
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  env = { ...opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }), DB: sqlite.d1 } as OpsEnv;
  db = dbFromEnv(env as never);
  ports = { ...agentPorts(), db } as unknown as AgentTestPorts;
  tg = ports.telegram;
  kv.setJson('agent.daily_digest', { enabled: true, mode: 'assist', value: {}, rev: 1 });
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

let n = 0;
async function fail(agent: OpenRun['agent'], trigger: OpenRun['trigger'], o: { output?: unknown; at?: number } = {}): Promise<string> {
  const { run_id } = await openRun(db, { agent, trigger, idempotency_key: `t:${++n}` });
  await closeRun(db, run_id, { status: 'failed', error: 'Ada Example', ...(o.output ? { output: o.output } : {}) }, { ...EMPTY_USAGE, by_step: {} });
  if (o.at) await db.update('agent_runs', { finished_at: new Date(o.at).toISOString() }, { filters: [['id', 'eq', run_id]] });
  return run_id;
}
/** A dispatcher tick this many minutes after the start of the test. */
const tick = (minutes = 5) => announceFailedRuns(env, ports as unknown as Ports, new Date(start + minutes * MIN));
const texts = () => tg.texts.map((t) => t.text);
const rows = () => sqlite.rows('SELECT outcome, error, subject_id FROM notice_log ORDER BY rowid');

describe('failed runs without a message of their own', () => {
  it('are named once, in one message without the error text', async () => {
    const ids = [await fail('cad', 'queue'), await fail('cad', 'queue'), await fail('marketing.send', 'dashboard')];
    expect(await tick()).toBe(3);
    expect(await tick(15)).toBe(0);
    expect(texts()).toEqual(['Failed runs: 3 (cad 2, marketing.send 1)\nhttps://www.micronshub.eu/dashboard/approvals']);
    expect(rows().map((r) => [r.outcome, r.subject_id]).sort()).toEqual(ids.map((id) => ['sent', id]).sort());
  });

  it('a reply mail that failed on its last attempt, through the dispatcher', async () => {
    const mail = 'c1000000-0000-4000-8000-000000000001';
    await openRun(db, { agent: 'quote.reply_poller', trigger: 'queue', idempotency_key: `inbound-reply:${mail}` });
    await failInboundReply({ inbound_email_id: mail }, { env, ports: ports as unknown as Ports }, 'reply_failed');
    ports.clock.now = () => new Date(start + 5 * MIN);
    const report = await dispatcherTick(env, { cron: '*/10 * * * *', scheduledTime: start, noRetry() {} } as unknown as ScheduledController, { ports: ports as unknown as Ports });
    expect(report).toMatchObject({ failed_runs_named: 1 });
    expect(texts()).toEqual([expect.stringContaining('quote.reply_poller 1')]);
  });

  it('nothing with the flag off, for a run closed this minute, or for one older than an hour', async () => {
    await fail('cad', 'queue');
    expect(await tick(0)).toBe(0);
    expect(await tick(70)).toBe(0);
    kv.setJson('agent.daily_digest', { enabled: false, mode: 'assist', value: {}, rev: 2 });
    expect(await tick()).toBe(0);
    expect(texts()).toEqual([]);
  });

  it('not those with their own message, a failure card, a trial run or an answer on the screen', async () => {
    const own = await fail('content_daily.sitemap', 'cron');
    await notifyText(env, db, { send: async () => ({ ok: true, status: 200 }) }, 'run_failed', 'x', { subject: { type: 'run', id: own } });
    await fail('quote', 'workflow', { output: { card_kind: 'failure' } });
    await fail('ops_digest', 'cron', { output: { shadow: true } });
    await fail('mcp', 'mcp');
    await fail('content_daily', 'dashboard');
    expect(await tick()).toBe(0);
    expect(texts()).toEqual([]);
  });

  it('an own message lost to a passing error does not count as told', async () => {
    const own = await fail('content_daily.translate', 'queue');
    await notifyText(env, db, { send: async () => ({ ok: false, status: 502 }) }, 'run_failed', 'x', { subject: { type: 'run', id: own } });
    expect(await tick()).toBe(1);
  });

  it('a job that starts again by itself: once a day; a customer matter every time', async () => {
    await fail('quote.reply_poller', 'cron');
    expect(await tick()).toBe(1);
    await fail('quote.reply_poller', 'cron', { at: start + 10 * MIN });
    await fail('quote.reply_poller', 'queue', { at: start + 10 * MIN });
    expect(await tick(15)).toBe(1);
    await fail('quote.reply_poller', 'cron', { at: start + 25 * 60 * MIN });
    expect(await tick(25 * 60 + 5)).toBe(1);
    expect(texts()).toHaveLength(3);
  });

  it('a passing error is tried again on the next tick, a refusal is recorded once', async () => {
    await fail('cad', 'queue');
    tg.failNext(1);
    expect(await tick()).toBe(0);
    expect(rows()).toEqual([]);
    expect(await tick(15)).toBe(1);
    await fail('cad', 'queue');
    tg.sendText = async () => { throw new Error('telegram sendMessage: 401'); };
    expect(await tick(15)).toBe(1);
    expect(await tick(25)).toBe(0);
    expect(rows().map((r) => [r.outcome, r.error])).toEqual([['sent', null], ['failed', 'http_401']]);
  });
});

it('a notice key that failed before: the next message takes over its row', async () => {
  const notice = { type: 'quote_won', content: { text: 'x' }, key: 'event:1' } as const;
  tg.failNext(1);
  expect((await notifyVia(env, ports, notice)).outcome).toBe('failed');
  expect((await notifyVia(env, ports, notice)).outcome).toBe('sent');
  expect((await notifyVia(env, ports, notice)).outcome).toBe('duplicate');
  expect(rows()).toEqual([expect.objectContaining({ outcome: 'sent', error: null })]);
});
