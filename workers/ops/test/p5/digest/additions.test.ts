// The Monday brief additions (src/digest/additions.ts, roadmap WP 1.7) against version 2 of the digest vectors, over the
// real engine and the migrated schema: the figures, the SQL spot check scripts/roadmap/digest-figures.v2.sql, the rules
// of "Needs you", and the stale runs of stuck.ts. Version 1 of the vectors stays valid with the added rows.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAP_FIELD, FLAG_REGISTRY as REGISTRY, type FlagRegistry } from '../../../../shared/src/flags/registry';
import { createSqliteDriver, type SqliteD1 } from '../../../../shared/test/helpers/sqlite-driver';
import { dbFromEnv } from '../../../src/db/factory';
import type { Db, Row } from '../../../src/db/postgrest';
import { createDraft } from '../../../src/drafts/index';
import { collectAdditions, REQUEST_LOOKBACK_DAYS, type DigestAdditions } from '../../../src/digest/additions';
import { collectMetrics, reportWindow } from '../../../src/digest/collect';
import { additionRows, figureRows } from '../../../src/digest/render';
import { collectStuck } from '../../../src/digest/stuck';
import type { OpsEnv } from '../../../src/env';
import { agentBindings, agentPorts, FakeClock, FakeKV } from '../../helpers/agent-env';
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
/** Switches flags on and fills in what they need from this Worker, so that only the runs can block. */
const switchOn = (...keys: string[]): void => {
  if (keys.includes('agent.quote')) sqlite.exec("INSERT INTO pricing_rules (process, rule_key, value, unit, is_active) VALUES ('cnc', 'test_rule', 1, 'eur', 1)");
  if (keys.includes('agent.voice')) {
    sqlite.exec("INSERT INTO site_index_pages (id, kind, language) VALUES ('p', 'article', 'en')");
    sqlite.exec(`UPDATE feature_flags SET value = '${JSON.stringify({ number: '+302100000000', opening_text: 'opening_v1' })}' WHERE key = 'agent.voice'`);
  }
  for (const key of keys) {
    sqlite.exec(`UPDATE feature_flags SET enabled = 1 WHERE key = '${key}'`);
    for (const n of FLAG_REGISTRY[key].needs ?? []) if (n.kind === 'env') for (const name of n.names) (env as unknown as Record<string, unknown>)[name] ||= 'set';
  }
};
const token = (c: string) => c.repeat(64);

/** Cost rows of paid flags that came after the vectors were written (vector files are never edited): nothing spent in the seed. */
const LATER_COSTS = [{ section: 'costs', figure: 'Ask for missing information: this month so far (now)', value: '0.00 USD of 2.00 USD' }];

describe('oracle version 2', () => {
  it('the figures and the list are the hand-computed ones', async () => {
    await seed();
    const a = await collect();
    // Paid flags that came after the vectors: the rows of the vectors cost them nothing, and their line shows it.
    const known = new Set(VECTORS_V2.expected_figures.map((r) => r.figure));
    const isLater = (r: { section: string; figure: string }) => r.section === 'costs' && !known.has(r.figure);
    const later = additionRows(a).filter(isLater);
    expect(additionRows(a).filter((r) => !isLater(r))).toEqual(VECTORS_V2.expected_figures);
    for (const figure of ['Website assistant', 'Ask for missing information', 'Drafts for social media']) expect(later.map((r) => r.figure)).toContain(`${figure}: this month so far (now)`);
    for (const r of later) expect(r.value, r.figure).toMatch(/^0\.00 USD (of \d+\.\d\d USD|\(no cap\))$/);
    expect(a.needs_you).toEqual(VECTORS_V2.expected_needs_you);
  });

  it('the SQL spot check gives the same values', async () => {
    await seed();
    const rows = sqlite.rows(SQL.replaceAll("'now'", `'${VECTORS.now}'`)).map((r) => ({ ...r }));
    const own = [...additionRows(await collect()), ...figureRows(await collectMetrics(digestHarness().db, W), await collectStuck(db, W, NOW))];
    expect(rows).toHaveLength(9);
    for (const r of rows) expect(own, String(r.figure)).toContainEqual(r);
  });

  it('the SQL spot check stays within the five SELECTs D1 takes in one UNION (the SQLite of the tests takes more)', () => {
    const terms = [1];
    let most = 1;
    for (const [t] of SQL.replace(/--.*|'(?:[^']|'')*'/g, '').matchAll(/[()]|\b(?:UNION|EXCEPT|INTERSECT)\b/g)) {
      if (t === '(') terms.push(1);
      else if (t === ')') terms.pop();
      else most = Math.max(most, ++terms[terms.length - 1]);
    }
    expect(terms).toHaveLength(1);
    expect(most).toBe(5);
  });

  it('another form has its own lines, in the report and in the SQL', async () => {
    await db.insert('form_errors', [{ day: '2026-10-06', form: 'nda', reason: 'server', count: 2 }]);
    const lines = (all: Array<Record<string, unknown>>) => all.filter((r) => r.section === 'mail_forms' && String(r.figure).includes(' form: ')).map((r) => `${r.figure}: ${r.value}`).sort();
    const rows = sqlite.rows(SQL.replaceAll("'now'", `'${VECTORS.now}'`)).map((r) => ({ ...r }));
    expect(lines(rows)).toEqual(['nda form: failed attempts: 2', 'nda form: our server failed: 2', 'quote form: failed attempts: 0']);
    expect(lines(additionRows(await collect()) as never)).toEqual(lines(rows));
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

describe('figures of later packages', () => {
  it('the AI cost of the website assistant stands beside its cap', async () => {
    await db.insert('agent_runs', [run(1, { agent: 'chat', trigger: 'manual', status: 'succeeded', started_at: '2026-10-05T08:00:00Z', cost_cents: 12 })]);
    expect((await collect()).costs).toContainEqual({ key: 'agent.chat', label: 'Website assistant', spent_cents: 12, cap_cents: 2000, unpriced_runs: 0 });
  });

  it('findings of the translation check need a look, with their own words, also while the nightly repair is on', async () => {
    switchOn('agent.site_repair', 'agent.content_daily');
    const at = '2026-10-06T05:10:00Z';
    await db.insert('site_findings', ['english_leftover', 'link_broken'].map((check_name) => ({ check_name, url: `/de/${check_name}`, target_url: '', first_seen_at: at, last_seen_at: at })));
    const a = await collect();
    expect(a.site).toEqual({ person: { english_leftover: 1, link_broken: 1 }, waiting: 0, fixed: 0 });
    expect(additionRows(a).filter((r) => r.section === 'site').map((r) => r.figure)).toEqual(expect.arrayContaining(['needs a look: translated pages with English text', 'needs a look: links that do not open']));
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

describe('orders on their way', () => {
  it('a button that waits for a parcel is neither an overdue approval nor a stale run; one whose decision died is stale', async () => {
    const card = { agent: 'order_status', started_at: '2026-09-01T08:00:00Z', approval_token_sha256: token('a'), output: { card_kind: 'order_status' } };
    await db.insert('agent_runs', [run(1, card)]);
    expect(await needs()).toEqual([]);
    expect((await collectStuck(db, W, NOW)).stale_runs.count).toBe(0);
    const count = () => sqlite.rows(SQL.replaceAll("'now'", `'${VECTORS.now}'`)).find((r) => r.section === 'stuck')?.value;
    expect(count()).toBe('0');
    await db.insert('agent_runs', [run(2, { ...card, status: 'running', approval_token_sha256: null })]);
    expect((await collectStuck(db, W, NOW)).stale_runs.count).toBe(1);
    expect(count()).toBe('1');
  });
});

describe('drafts of the later packages', () => {
  it('follow-ups of a quote, questions and order mails that wait are no stale runs; the oldest one is named', async () => {
    const clock = new FakeClock(new Date('2026-10-01T08:00:00Z').getTime());
    const ports = agentPorts({ db: db as never, clock });
    for (const channel of ['quote_follow_up', 'missing_info', 'order_update'] as const) await createDraft({ ...env, AGENT_APPROVAL_SECRET: 'approval-test-value' } as OpsEnv, ports, { channel, source: 'test', dedupe_key: channel, title: 'T', subject: 'S', body: 'B' });
    sqlite.exec("UPDATE agent_runs SET started_at = '2026-10-01T08:00:00Z'");
    expect(sqlite.rows("SELECT status FROM agent_runs WHERE agent = 'drafts'").map((r) => r.status)).toEqual(Array(3).fill('waiting_human'));
    expect((await collectStuck(db, W, NOW)).stale_runs.count).toBe(0);
    expect((await needs()).map((x) => [x.rule, x.text])).toEqual([['approval', 'Decide about a drafted text: the oldest open approval, from 2026-10-01 08:00 UTC']]);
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
    switchOn('agent.growth.tenders', 'agent.growth.hn', 'agent.growth.reddit');
    await db.insert('agent_runs', [failed(1), failed(2, { agent: 'growth.hn', error: 'timeout' }), failed(3, { agent: 'growth.reddit', started_at: '2026-10-01T08:00:00Z' })]);
    expect(await needs()).toEqual([{ rule: 'blocked', text: 'The job "growth.tenders" stopped because a setting is missing; the run names it', path: `/dashboard/approvals?run=${rid(1)}` }]);
    await db.insert('agent_runs', [failed(4, { status: 'succeeded', error: null, started_at: '2026-10-11T10:00:00Z' })]);
    expect(await needs()).toEqual([]);
  });

  it('a Workflow run that waits on its failure card for a missing setting, however old; gone after a newer good run', async () => {
    switchOn('agent.quote');
    const card = (n: number, o: Row): Row => run(n, { approval_token_sha256: token(String(n)), parked_reason: 'failed', output: { card_kind: 'failure' }, ...o });
    await db.insert('agent_runs', [
      run(1, { agent: 'drafts', started_at: '2026-09-20T08:00:00Z', approval_token_sha256: token('a'), output: { card_kind: 'draft' } }),
      card(2, { error: 'config_missing: QUOTE_FROM', started_at: '2026-09-28T08:00:00Z', updated_at: '2026-10-11T08:00:00Z' }),
      // Started later, but it stopped before the card came.
      run(3, { status: 'cancelled', started_at: '2026-10-09T08:00:00Z' }),
    ]);
    expect((await needs()).map((x) => [x.rule, x.path])).toEqual([['approval', `/dashboard/approvals?run=${rid(1)}`], ['blocked', `/dashboard/approvals?run=${rid(2)}`]]);
    await db.insert('agent_runs', [run(4, { status: 'succeeded', started_at: '2026-10-11T10:00:00Z' })]);
    expect((await needs()).map((x) => x.rule)).toEqual(['approval']);
    await db.insert('agent_runs', [card(5, { error: 'llm_timeout', started_at: '2026-10-11T11:00:00Z', updated_at: '2026-10-11T11:00:00Z' })]);
    expect((await needs()).map((x) => x.rule)).toEqual(['approval']);
  });

  it('a job that is switched off is left out, also one under the switch of another job', async () => {
    await db.insert('agent_runs', [
      failed(1),
      failed(2, { agent: 'content_daily.translate' }),
      failed(3, { agent: 'marketing.followups' }),
      run(4, { agent: 'growth.xometry', status: 'failed', error: 'token_rejected', output: { auth: 'rejected' } }),
      run(5, { agent: 'quote.reply_poller', status: 'succeeded', output: { accounts: { a1: { errors: ['invalid_grant'] } } } }),
    ]);
    expect(await needs()).toEqual([]);
    // The poller also runs for campaign replies while the quote job is off.
    sqlite.exec(`UPDATE feature_flags SET value = '{"campaign_replies":true}' WHERE key = 'agent.quote'`);
    expect((await needs())[0].text).toContain('Gmail');
    switchOn('agent.content_daily');
    expect((await needs())[0].path).toContain(rid(2));
    sqlite.exec('UPDATE feature_flags SET enabled = 0');
    env.MARKETING_FOLLOWUPS_ENABLED = 'true';
    expect((await needs())[0].path).toContain(rid(3));
  });

  it.each([['rfq_suggest', 'agent.rfq_suggest'], ['site_index', 'agent.site_index'], ['order_status', 'agent.order_updates'], ['rfq_intake.ack', 'agent.rfq_intake'], ['missing_info', 'agent.missing_info'], ['drawing_check', 'site.drawing_check'], ['social_drafts', 'agent.social_drafts'], ['ai_visibility', 'agent.ai_visibility'], ['phone', 'agent.voice'], ['content_daily.topics', 'agent.content_daily']])('the job %s counts only while %s is on', async (agent, key) => {
    await db.insert('agent_runs', [failed(1, { agent })]);
    expect(await needs()).toEqual([]);
    switchOn(key);
    expect((await needs()).map((x) => x.path)).toEqual([`/dashboard/approvals?run=${rid(1)}`]);
  });

  it('"Ask partners for cost" on without an active partner is named', async () => {
    switchOn('quote.partner_cost_link');
    sqlite.exec('UPDATE production_partners SET active = 0');
    expect((await needs()).map((x) => x.text)).toEqual(['"Ask partners for cost" is switched on, but something is missing. Add a production partner with an e-mail address.']);
  });

  it('"Ask partners for cost" on with an applicant only is named, too', async () => {
    switchOn('quote.partner_cost_link');
    sqlite.exec("UPDATE production_partners SET active = 0, status = 'applicant'");
    expect((await needs()).map((x) => x.text)).toEqual([expect.stringContaining('Add a production partner')]);
  });

  it('"Look up companies" without a key is named; a key stored in the settings is enough', async () => {
    switchOn('agent.enrichment');
    (env as unknown as Record<string, unknown>).APOLLO_API_KEY = '';
    expect((await needs()).map((x) => x.text)).toEqual([expect.stringMatching(/^"Look up companies and score leads" is switched on, but something is missing\./)]);
    await db.insert('app_settings', { key: 'apollo_api_key', value: 'stored' });
    expect(await needs()).toEqual([]);
  });

  it('five article drafts nobody has read are named, only while the content engine is on (roadmap WP 7.1)', async () => {
    await db.insert('articles', Array.from({ length: 5 }, (_, i) => ({ id: rid(50 + i), title: `T${i}`, slug: `t${i}`, content: 'x', language: 'en', status: 'draft' })));
    await db.insert('article_reviews', Array.from({ length: 5 }, (_, i) => ({ article_id: rid(50 + i), state: 'checked' })));
    switchOn('agent.content_daily');
    expect(await needs()).toEqual([]);
    sqlite.exec(`UPDATE feature_flags SET value = '{"fact_check":true}' WHERE key = 'agent.content_daily'`);
    expect(await needs()).toMatchObject([{ text: expect.stringContaining('Read the article drafts'), path: '/dashboard/blog' }]);
    await db.update('article_reviews', { released_at: NOW.toISOString() }, { filters: [['article_id', 'eq', rid(50)]] });
    expect(await needs()).toEqual([]);
  });

  it('the calculators: a live cost estimate without rates is named, the others need nothing', async () => {
    switchOn('site.calculators');
    const live = (...tools: string[]) => sqlite.exec(`UPDATE feature_flags SET value = '${JSON.stringify({ live: tools })}' WHERE key = 'site.calculators'`);
    live('sheet-weight');
    expect(await needs()).toEqual([]);
    live('sheet-weight', 'laser-cutting-cost');
    expect((await needs()).map((x) => x.text)).toEqual(['"Calculators" is switched on, but something is missing. Enter the rates for the laser cutting estimate, or leave that calculator out.']);
  });

  it.each([['agent.chat', 'chat'], ['agent.translation_check', 'translation_check']])('%s: a run that stopped for a missing setting counts only while the switch is on', async (key, agent) => {
    await db.insert('agent_runs', [failed(1, { agent })]);
    expect(await needs()).toEqual([]);
    switchOn(key);
    if (key === 'agent.chat') await db.insert('site_index_pages', { id: 'p', kind: 'article', language: 'en', url: '/en/a', sections: [], pending: [], indexed_at: NOW.toISOString() });
    expect((await needs()).map((x) => x.path)).toEqual([`/dashboard/approvals?run=${rid(1)}`]);
  });

  it('a refused mail account stays named after a reply run and an interrupted poll; gone after a good poll', async () => {
    switchOn('agent.quote');
    const poll = (n: number, at: string, o: Row): Row => run(n, { agent: 'quote.reply_poller', status: 'succeeded', started_at: at, ...o });
    await db.insert('agent_runs', [
      poll(1, '2026-10-12T04:20:00Z', { output: { accounts: { a1: { errors: ['invalid_grant'] }, a2: { errors: [] } } } }),
      poll(2, '2026-10-12T04:21:00Z', { trigger: 'queue', output: { already: 'attached' } }),
      poll(3, '2026-10-12T04:22:00Z', { status: 'failed', error: 'interrupted' }),
    ]);
    expect((await needs()).map((x) => x.text)).toEqual(['Connect the Gmail account again: customer replies in it are not read until then']);
    await db.insert('agent_runs', [poll(4, '2026-10-12T04:30:00Z', { output: { accounts: { a1: { errors: [] }, a2: { errors: [] } } } })]);
    expect(await needs()).toEqual([]);
  });

  it('a refused Xometry account stays named after a scan without an answer; gone after a good answer', async () => {
    switchOn('agent.growth.xometry');
    const scan = (n: number, output: Row): Row => run(n, { agent: 'growth.xometry', status: 'skipped', started_at: `2026-10-11T${10 + n}:00:00Z`, output });
    await db.insert('agent_runs', [scan(1, { auth: 'rejected' }), scan(2, { reason: 'overlap' }), scan(3, { auth: 'unknown' })]);
    expect((await needs()).map((x) => x.text)).toEqual(['Renew the access of the Xometry account: its jobs are not read until then']);
    await db.insert('agent_runs', [scan(4, { auth: 'ok' })]);
    expect(await needs()).toEqual([]);
  });

  it('a refused mail account, then a refused Xometry account', async () => {
    switchOn('agent.quote', 'agent.growth.xometry');
    await db.insert('agent_runs', [run(1, { agent: 'growth.xometry', status: 'succeeded', output: { auth: 'rejected' } })]);
    expect((await needs()).map((x) => x.text)).toEqual(['Renew the access of the Xometry account: its jobs are not read until then']);
    await db.insert('agent_runs', [run(2, { agent: 'quote.reply_poller', status: 'succeeded', output: { accounts: { a1: { errors: ['invalid_grant'] } } } })]);
    expect((await needs()).map((x) => x.text)).toEqual(['Connect the Gmail account again: customer replies in it are not read until then']);
  });

  it('Google search: without a connection, then while the newest report was refused; not while the switch is off', async () => {
    const refused = { iso_week: '2026-W41', state: 'reconnect_needed', summary: {} };
    await db.insert('gsc_weekly_reports', refused);
    expect(await needs()).toEqual([]);
    switchOn('agent.gsc_weekly');
    expect((await needs()).map((x) => x.text)).toEqual(['"Weekly Google search report" is switched on, but something is missing. Press "Connect Google" in Settings, Integrations.']);
    await db.insert('gsc_config', { id: 1, client_id: 'c', client_secret: 'made-up', refresh_token: 'made-up', service_account: {} });
    expect(await needs()).toEqual([{ rule: 'blocked', text: expect.stringContaining('Press "Connect Google"'), path: '/dashboard/settings' }]);
    await db.insert('gsc_weekly_reports', { ...refused, iso_week: '2026-W42', state: 'rate_limited' });
    expect(await needs()).toEqual([]);
  });

  it('orders whose VAT number is wrong or could not be checked, until somebody has looked at them (WP 8.2)', async () => {
    const [order, other] = [rid(71), rid(72)];
    await db.insert('orders', [order, other].map((id) => ({ id, title: 'x', status: 'new' })));
    await db.insert('order_vat_checks', [{ order_id: order, state: 'invalid', given: 'DE1' }, { order_id: other, state: 'valid' }]);
    expect(await needs()).toEqual([]);
    switchOn('portal.vat_check');
    expect(await needs()).toEqual([{ rule: 'blocked', text: 'Look at the VAT number of an order before the invoice: it is wrong or could not be checked', path: `/dashboard/orders/${order}` }]);
    await db.update('order_vat_checks', { reviewed_at: '2026-10-01T00:00:00Z' }, { filters: [['order_id', 'eq', order]] });
    expect(await needs()).toEqual([]);
  });

  it('new companies: while the newest run was refused by something only the owner can change', async () => {
    const at = (n: number, state: string) => run(n, { agent: 'outreach', status: 'skipped', started_at: `2026-10-0${n}T05:20:00Z`, output: { state } });
    await db.insert('agent_runs', [at(1, 'permission_missing')]);
    expect(await needs()).toEqual([]);
    sqlite.exec(`UPDATE feature_flags SET value = '{"countries":["GB"],"sender_name":"x","mailbox":"x","privacy_published":true}' WHERE key = 'agent.outreach'`);
    switchOn('agent.outreach');
    expect(await needs()).toEqual([{ rule: 'blocked', text: expect.stringContaining('tick every box'), path: '/dashboard/settings' }]);
    await db.insert('agent_runs', [at(2, 'google_unavailable')]);
    expect(await needs()).toEqual([]);
  });

  it('the radar: while it has no country to look in', async () => {
    const at = (n: number, state: string) => run(n, { agent: 'lead_radar', status: 'skipped', started_at: `2026-10-0${n}T04:50:00Z`, output: { state } });
    await db.insert('agent_runs', [at(1, 'no_countries')]);
    expect(await needs()).toEqual([]);
    sqlite.exec(`UPDATE feature_flags SET value = '{"sources":["ted_awards"]}' WHERE key = 'agent.lead_radar'`);
    switchOn('agent.lead_radar');
    expect(await needs()).toEqual([{ rule: 'blocked', text: expect.stringContaining('Enter a country'), path: '/dashboard/settings' }]);
    await db.insert('agent_runs', [at(2, 'ok')]);
    expect(await needs()).toEqual([]);
    await db.insert('agent_runs', [{ ...at(3, 'ok'), output: { state: 'ok', size_open: 4, provider: 'off' } }]);
    expect(await needs()).toEqual([{ rule: 'blocked', text: expect.stringContaining('Look up companies'), path: '/dashboard/settings' }]);
    await db.insert('agent_runs', [{ ...at(4, 'ok'), output: { state: 'ok', size_open: 4, provider: 'capped' } }]);
    expect(await needs()).toEqual([]);
  });

  it('three rules, three items, always in the same order', async () => {
    await seed();
    switchOn('agent.growth.tenders');
    await db.insert('agent_runs', [failed(1)]);
    expect((await needs()).map((x) => x.rule)).toEqual(['approval', 'request', 'blocked']);
  });
});
