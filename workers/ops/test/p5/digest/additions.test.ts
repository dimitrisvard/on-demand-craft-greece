// The Monday brief additions (src/digest/additions.ts, roadmap WP 1.7) against version 2 of the digest vectors, over the
// real engine and the migrated schema: the figures, the SQL spot check scripts/roadmap/digest-figures.v2.sql, the rules
// of "Needs you", and the stale runs of stuck.ts. Version 1 of the vectors stays valid with the added rows.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAP_FIELD, FLAG_REGISTRY as REGISTRY, type FlagRegistry } from '../../../../shared/src/flags/registry';
import { createSqliteDriver, type SqliteD1 } from '../../../../shared/test/helpers/sqlite-driver';
import { dbFromEnv } from '../../../src/db/factory';
import type { Db, Row } from '../../../src/db/postgrest';
import { collectAdditions, REQUEST_LOOKBACK_DAYS, type DigestAdditions } from '../../../src/digest/additions';
import { collectMetrics, reportWindow } from '../../../src/digest/collect';
import { additionRows, figureRows } from '../../../src/digest/render';
import { collectStuck } from '../../../src/digest/stuck';
import type { OpsEnv } from '../../../src/env';
import { agentBindings, FakeKV } from '../../helpers/agent-env';
import { opsEnv } from '../../helpers/ops';
import { digestHarness, VECTORS, VECTORS_V2 } from './helpers';

const FLAG_REGISTRY: FlagRegistry = REGISTRY;
const SQL = readFileSync(new URL('../../../../../scripts/roadmap/digest-figures.v2.sql', import.meta.url), 'utf8');
const W = reportWindow(VECTORS.iso_week)!;
const NOW = new Date(VECTORS.now);
const rid = (n: number) => `c9000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let sqlite: SqliteD1;
let env: OpsEnv;
let db: Db;

beforeEach(() => {
  sqlite = createSqliteDriver();
  env = { ...opsEnv({ ...agentBindings({ FLAGS: new FakeKV() as unknown as KVNamespace }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }), DB: sqlite.d1 } as OpsEnv;
  db = dbFromEnv(env as never);
  sqlite.exec("UPDATE feature_flags SET enabled = 0, value = '{}'");
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

async function seed(): Promise<void> {
  for (const table of ['rfqs', 'quote_workflows', 'agent_runs']) await db.insert(table, VECTORS.seed[table]);
  for (const [table, rows] of Object.entries(VECTORS_V2.seed)) await db.insert(table, rows);
  for (const c of VECTORS_V2.caps) sqlite.exec(`UPDATE feature_flags SET value = '${JSON.stringify({ [CAP_FIELD]: c.cap_cents })}' WHERE key = '${c.key}'`);
}
const collect = (now = NOW): Promise<DigestAdditions> => collectAdditions(env, db, W, now);
const needs = async () => (await collect()).needs_you;
const run = (n: number, o: Row): Row => {
  const r: Row = { id: rid(n), agent: 'quote', trigger: 'cron', idempotency_key: `t:${n}`, status: 'waiting_human', started_at: '2026-10-10T08:00:00Z', ...o };
  return { ...r, finished_at: ['running', 'waiting_human'].includes(String(r.status)) ? null : r.started_at };
};
const token = (c: string) => c.repeat(64);

describe('oracle version 2', () => {
  it('the figures and the list are the hand-computed ones', async () => {
    await seed();
    const a = await collect();
    expect(additionRows(a)).toEqual(VECTORS_V2.expected_figures);
    expect(a.needs_you).toEqual(VECTORS_V2.expected_needs_you);
  });

  it('the SQL spot check gives the same values', async () => {
    await seed();
    const rows = sqlite.rows(SQL.replaceAll("'now'", `'${VECTORS.now}'`)).map((r) => ({ ...r }));
    const own = [...additionRows(await collect()), ...figureRows(await collectMetrics(digestHarness().db, W), await collectStuck(db, W, NOW))];
    expect(rows).toHaveLength(8);
    for (const r of rows) expect(own, String(r.figure)).toContainEqual(r);
  });

  it('every figure of version 1 stays as it was with the added rows: a waiting draft is not a stale run', async () => {
    const h = digestHarness();
    h.db.seed('agent_runs', structuredClone(VECTORS_V2.seed.agent_runs));
    const stuck = await collectStuck(h.db, W, NOW);
    const own = figureRows(await collectMetrics(h.db, W), stuck).filter((r) => r.section === 'stuck');
    for (const r of VECTORS.expected_figures.filter((x) => x.section === 'stuck')) expect(own).toContainEqual(r);
    expect(stuck.stale_runs.items.map((x) => x.agent)).not.toContain('drafts');
    h.db.seed('agent_runs', [run(1, { agent: 'drafts', status: 'running', started_at: '2026-10-01T08:00:00Z' })]);
    expect((await collectStuck(h.db, W, NOW)).stale_runs.count).toBe(stuck.stale_runs.count + 1);
  });

  it('an empty system: zeros, every paid flag with its default cap, nothing needed', async () => {
    const a = await collect();
    expect(a).toMatchObject({ mail: { bounced: 0, complained: 0 }, forms: { quote: {} }, site: { person: {}, waiting: 0, fixed: 0 }, needs_you: [] });
    expect(a.costs.map((c) => c.key)).toEqual(Object.keys(FLAG_REGISTRY).filter((k) => FLAG_REGISTRY[k].cost));
  });
});

describe('needs you: approval', () => {
  it('only a run with a live token counts, the oldest first; the title of the card stays out', async () => {
    await db.insert('agent_runs', [
      run(1, { started_at: '2026-10-01T08:00:00Z' }),
      run(2, { started_at: '2026-10-03T08:00:00Z', approval_token_sha256: token('a'), output: { card_kind: 'quote', card: { title: 'Example GmbH' } } }),
      run(3, { started_at: '2026-10-02T08:00:00Z', output: { card_kind: 'reply' }, status: 'cancelled' }),
      run(4, { started_at: '2026-10-04T08:00:00Z', approval_token_sha256: token('c') }),
    ]);
    const items = await needs();
    expect(items).toEqual([{ rule: 'approval', text: 'Decide about a quote: the oldest open approval, from 2026-10-03 08:00 UTC', path: `/dashboard/approvals?run=${rid(2)}` }]);
  });
});

describe('needs you: request', () => {
  const rfq = (n: number, created_at: string, o: Row = {}): Row => ({ id: rid(n), company_name: 'Example GmbH', source: 'web', status: 'received', created_at, rfq_number: `RFQ-20261001-${n}`, ...o });
  it('skips quoted, closed and very old requests', async () => {
    await db.insert('rfqs', [
      rfq(1, new Date(NOW.getTime() - (REQUEST_LOOKBACK_DAYS + 1) * 86_400_000).toISOString()),
      rfq(2, '2026-10-01T08:00:00Z', { status: 'sent' }),
      rfq(3, '2026-10-02T08:00:00Z'),
      rfq(4, '2026-10-03T08:00:00Z', { status: 'draft' }),
      rfq(5, '2026-10-04T08:00:00Z'),
    ]);
    await db.insert('business_events', [{ type: 'quote_sent', subject_type: 'rfq', subject_id: rid(3), event_key: 'quote_sent:x' }]);
    const items = await needs();
    expect(items).toEqual([{ rule: 'request', text: 'Answer request RFQ-20261001-4: the oldest one without a quote, from 2026-10-03 08:00 UTC', path: `/dashboard/requests/${rid(4)}` }]);
    expect(JSON.stringify(items)).not.toContain('Example');
  });
});

describe('needs you: a blocked step', () => {
  const failed = (n: number, o: Row = {}) => run(n, { agent: 'growth.tenders', status: 'failed', error: 'config_missing', started_at: '2026-10-11T08:00:00Z', ...o });

  it('a flag that is on while something is missing; an off one never; needs of the site Worker are not judged', async () => {
    const withNeed = Object.keys(FLAG_REGISTRY).find((k) => (FLAG_REGISTRY[k].needs ?? []).some((n) => n.kind === 'env' && n.worker !== 'site'))!;
    const need = FLAG_REGISTRY[withNeed].needs!.find((n) => n.kind === 'env' && n.worker !== 'site')! as { names: readonly string[] };
    for (const name of need.names) (env as unknown as Record<string, unknown>)[name] = '';
    expect(await needs()).toEqual([]);
    sqlite.exec(`UPDATE feature_flags SET enabled = 1 WHERE key = '${withNeed}'`);
    const [item] = await needs();
    expect(item).toMatchObject({ rule: 'blocked', path: '/dashboard/approvals' });
    expect(item.text).toContain(`"${FLAG_REGISTRY[withNeed].label}" is switched on, but something is missing.`);
    const siteOnly = Object.keys(FLAG_REGISTRY).filter((k) => FLAG_REGISTRY[k].needs?.length && FLAG_REGISTRY[k].needs!.every((n) => n.kind === 'env' && n.worker === 'site'));
    sqlite.exec('UPDATE feature_flags SET enabled = 0');
    for (const k of siteOnly) sqlite.exec(`UPDATE feature_flags SET enabled = 1 WHERE key = '${k}'`);
    expect(await needs()).toEqual([]);
  });

  it('a job whose newest finished run stopped for a missing setting; gone after a good run or a week', async () => {
    await db.insert('agent_runs', [failed(1), failed(2, { agent: 'growth.hn', error: 'timeout' }), failed(3, { agent: 'growth.reddit', started_at: '2026-10-01T08:00:00Z' })]);
    expect(await needs()).toEqual([{ rule: 'blocked', text: 'The job "growth.tenders" stopped because a setting is missing; the run names it', path: `/dashboard/approvals?run=${rid(1)}` }]);
    await db.insert('agent_runs', [failed(4, { status: 'succeeded', error: null, started_at: '2026-10-11T10:00:00Z' })]);
    expect(await needs()).toEqual([]);
  });

  it('a refused mail account, then a refused Xometry account', async () => {
    await db.insert('agent_runs', [run(1, { agent: 'growth.xometry', status: 'succeeded', output: { auth: 'rejected' } })]);
    expect((await needs()).map((x) => x.text)).toEqual(['Renew the access of the Xometry account: its jobs are not read until then']);
    await db.insert('agent_runs', [run(2, { agent: 'quote.reply_poller', status: 'succeeded', output: { accounts: { a1: { errors: ['invalid_grant'] } } } })]);
    expect((await needs()).map((x) => x.text)).toEqual(['Connect the Gmail account again: customer replies in it are not read until then']);
  });

  it('three rules, three items, always in the same order', async () => {
    await seed();
    await db.insert('agent_runs', [failed(1)]);
    expect((await needs()).map((x) => x.rule)).toEqual(['approval', 'request', 'blocked']);
  });
});
