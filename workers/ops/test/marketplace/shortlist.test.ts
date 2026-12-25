// The morning list of marketplace requests end to end (roadmap WP 6.1) on the migrated schema: the scheduler, the
// cards, the cost from a partner and the hand-over. Requests, partners and prices are invented.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformRequest } from '../../../shared/src/business/marketplaces';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { decide } from '../../src/agents/decision';
import { runSchedule } from '../../src/cron/run-schedule';
import { dbFromEnv } from '../../src/db/factory';
import { collectAdditions } from '../../src/digest/additions';
import { collectPipeline } from '../../src/digest/collect';
import { DRAFT_TTL_MS, expireDrafts } from '../../src/drafts/index';
import type { DraftRow } from '../../src/drafts/store';
import { patchDraft } from '../../src/drafts/store';
import type { OpsEnv } from '../../src/env';
import { requestOfDraft } from '../../src/marketplace/request';
import { storeRequests } from '../../src/marketplace/store';
import { saveMargin } from '../../src/partner-cost/margin';
import { loadState, submit } from '../../src/partner-cost/service';
import { getPartnerCost } from '../../src/db/repos/partner-costs';
import type { AgentEventV1 } from '../../src/queues/messages';
import { agentBindings, agentPorts, FakeClock, FakeKV, FakeQueue, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const TENANT = '00000000-0000-0000-0000-000000000001';
const PARTNER = 'd1000000-0000-4000-8000-000000000002';
const ACTOR = 'user:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const MORNING = Date.parse('2026-12-28T05:40:00Z');

let sqlite: SqliteD1;
let env: OpsEnv;
let ports: AgentTestPorts;
let kv: FakeKV;
let queue: FakeQueue<AgentEventV1>;
let lines: string[];

beforeEach(() => {
  vi.useFakeTimers({ now: MORNING, toFake: ['Date'] });
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  queue = new FakeQueue();
  env = opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace }), AGENT_APPROVAL_SECRET: 'approval-test-value', AGENT_EVENTS: queue as never, DB: sqlite.d1, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) } as never);
  ports = agentPorts({ db: dbFromEnv(env) as never, clock: new FakeClock(MORNING) });
  flag('agent.techpilot', true);
  flag('quote.partner_cost_link', true);
  lines = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.join(' ')));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  const quiet = JSON.stringify([lines, sqlite.rows("SELECT output FROM agent_runs WHERE agent = 'techpilot'")]);
  sqlite.close();
  expect(quiet).not.toMatch(/Example|S235|Germany/);
});

const flag = (key: string, enabled: boolean, value: Record<string, unknown> = {}) => kv.setJson(key, { enabled, mode: 'auto', value, rev: 2 });
const setNow = (iso: string) => {
  vi.setSystemTime(new Date(iso));
  (ports.clock as FakeClock).now = () => new Date(iso);
};
const request = (n: number, o: Partial<PlatformRequest> = {}, facts: PlatformRequest['facts'] = {}): PlatformRequest => ({
  number: `TP-100000${n}`, title: `Example part ${n}`, deadline: '2027-01-15', url: `https://www.techpilot.com/r/100000${n}`,
  ...o, facts: { process: 'Laser cutting', material: 'S235JR', quantity: '100', country: 'Germany', drawing: 'yes', ...facts },
});
const store = (...r: PlatformRequest[]) => storeRequests(ports.db, 'techpilot', r, null);
const morning = async (day = '2026-12-28') => (await runSchedule(env, Date.parse(`${day}T05:40:00Z`), { ports: ports as never, memo: new Set() })).fired.find((f) => f.job === 'techpilot')?.outcome;
const cards = () => ports.telegram.cards.map((c) => c.card);
const drafts = () => ports.db.select<DraftRow & Record<string, unknown>>('drafts', { order: [{ column: 'created_at', ascending: true }], limit: 50 });
const draftOf = async (n: number) => (await drafts()).find((d) => d.dedupe_key === `techpilot:TP-100000${n}`) as DraftRow;
const detail = (d: DraftRow, label: string) => d.details.find((x) => x.label === label)?.value;

describe('rows', () => {
  it('a repeated mail makes no second row; it adds what was missing and the later deadline, in any order', async () => {
    const first = request(1, { url: null }, { tolerance: undefined as never });
    delete first.facts.tolerance;
    const second = request(1, { deadline: '2027-01-20' }, { tolerance: '+/- 0.1 mm', deadline: '20.01.2027', material: 'other' });
    expect(await store(first)).toEqual({ created: 1, known: 0 });
    expect(await store(second)).toEqual({ created: 0, known: 1 });
    expect(await store(second, request(2))).toEqual({ created: 1, known: 1 });
    expect(await store(first)).toEqual({ created: 0, known: 1 });
    const rows = await ports.db.select('techpilot_rfqs', { order: [{ column: 'request_number' }] });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ deadline: '2027-01-20', url: second.url, facts: { material: 'S235JR', tolerance: '+/- 0.1 mm', deadline: '20.01.2027' } });
  });
});

it('the largest mail fits into the limits of the database, also a second time', async () => {
  const all = Array.from({ length: 50 }, (_, i) => request(1, { number: `TP-${2_000_000 + i}` }));
  expect(await store(...all)).toEqual({ created: 50, known: 0 });
  expect(await store(...all.map((r) => ({ ...r, deadline: '2027-03-01' })))).toEqual({ created: 0, known: 50 });
  expect(sqlite.rows("SELECT count(*) AS n FROM techpilot_rfqs WHERE deadline = '2027-03-01'")).toEqual([{ n: 50 }]);
});

describe('the morning list', () => {
  it('switched off: nothing runs. On, with nothing open: a run and no message', async () => {
    flag('agent.techpilot', false);
    await store(request(1));
    expect(await morning()).toBe('flag_off');
    flag('agent.techpilot', true);
    await ports.db.update('techpilot_rfqs', { deadline: '2026-12-27' }, { filters: [['request_number', 'eq', 'TP-1000001']] });
    expect(await morning()).toBe('created');
    expect([ports.telegram.cards.length, ports.telegram.texts.length, (await drafts()).length]).toEqual([0, 0, 0]);
  });

  it('the best three by the fit rules, then the nearest deadline; expired ones drop out; each is suggested once', async () => {
    await store(
      request(1, {}, { process: 'Forging' }), request(2, { deadline: '2027-01-20' }), request(3, { deadline: '2026-12-28' }), request(4, { deadline: '2026-12-27' }),
      request(5, { deadline: null }, { deadline: '05/06/2027' }), request(6, {}, { material: 'on request' }),
    );
    expect(await morning()).toBe('created');
    expect(cards().map((c) => c.title.match(/TP-\d+/)?.[0])).toEqual(['TP-1000003', 'TP-1000002', 'TP-1000005']);
    expect(await morning()).toBe('exists');
    expect(cards()).toHaveLength(3);
    expect(sqlite.rows("SELECT output FROM agent_runs WHERE agent = 'techpilot'").map((r) => JSON.parse(String(r.output)))).toEqual([{ open: 5, suggested: 3, closed: 0, updated: 0, failed: 0 }]);
    setNow('2026-12-29T05:40:00Z');
    expect(await morning('2026-12-29')).toBe('created');
    expect(cards().slice(3).map((c) => c.title.match(/TP-\d+/)?.[0]).sort()).toEqual(['TP-1000001', 'TP-1000006']);
    // The first card's deadline (28 December) has passed: it closes by itself.
    expect((await draftOf(3)).status).toBe('expired');
    expect((await draftOf(2)).status).toBe('pending');
    expect(detail(await draftOf(5), 'Deadline')).toBe('05/06/2027 (not read as a date)');
  });

  it('without a readable deadline a request is dropped after 30 days', async () => {
    await store(request(1, { deadline: null }));
    setNow('2027-02-15T05:40:00Z');
    expect(await morning('2027-02-15')).toBe('created');
    expect(cards()).toEqual([]);
  });

  it('nothing could be shown: the run fails, and the next morning tries the same requests again', async () => {
    await store(request(1));
    const real = ports.db.insert.bind(ports.db);
    const send = vi.spyOn(ports.db, 'insert').mockImplementation((async (table: string, ...a: unknown[]) => {
      if (table === 'drafts') throw new Error('down');
      return (real as (...x: unknown[]) => unknown)(table, ...a);
    }) as never);
    expect(await morning()).toBe('error');
    expect(sqlite.rows("SELECT status, error FROM agent_runs WHERE agent = 'techpilot'")).toEqual([{ status: 'failed', error: 'ShortlistNotShown' }]);
    send.mockRestore();
    setNow('2026-12-29T05:40:00Z');
    await morning('2026-12-29');
    expect(cards().map((c) => c.title.match(/TP-\d+/)?.[0])).toEqual(['TP-1000001']);
  });

  it('confirmed limits change the order; without them the card says "not checked"', async () => {
    await store(request(1, {}, { quantity: '5000' }), request(2, { deadline: '2027-01-20' }));
    await morning();
    expect(cards()[0].title).toContain('TP-1000001');
    expect(detail(await draftOf(1), 'Not checked')).toMatch(/size \(no confirmed limit\).*quantity \(no confirmed limit\).*tolerance.*country/);
    await store(request(3, {}, { quantity: '5000' }), request(4, { deadline: '2027-01-20' }));
    flag('agent.missing_info', false, { max_quantity: 1000 });
    ports.telegram.cards.length = 0;
    expect(await morning('2026-12-29')).toBe('created');
    expect(cards().map((c) => c.title.match(/TP-\d+/)?.[0])).toEqual(['TP-1000004', 'TP-1000003']);
    expect(detail(await draftOf(3), 'Fit')).toContain('quantity: outside the limit: up to 1000');
  });
});

describe('the card', () => {
  it('needs cost: a gap in the text, the button to the marketplace, hand-over only: nothing is ever sent', async () => {
    await store(request(1));
    await morning();
    const d = await draftOf(1);
    expect(d).toMatchObject({ channel: 'techpilot_offer', language: 'de', target: 'Techpilot, request TP-1000001', target_url: 'https://www.techpilot.com/r/1000001' });
    expect(detail(d, 'Draft cost')).toBe('needs cost');
    expect(d.body).toBe('TEIL: Example part 1\nMENGE: 100\nEINZELPREIS: ____ EUR\n\nLIEFERZEIT: 21 Arbeitstage\nAlle Preise verstehen sich in EUR ohne Umsatzsteuer.\n\nMicrons Hub');
    const { card } = ports.telegram.cards[0];
    expect(card).toMatchObject({ allowed_verbs: ['approve', 'edit', 'reject'], link: { label: 'Open on Techpilot', url: 'https://www.techpilot.com/r/1000001' } });
    const row = sqlite.rows("SELECT id, output, approval_token_sha256 AS sha FROM agent_runs WHERE agent = 'drafts'")[0];
    expect(JSON.parse(String(row.output))).toMatchObject({ draft_mode: 'hand_over' });
    const r = await decide(env, ports as never, { run_id: String(row.id), verb: 'approve', actor: ACTOR, channel: 'dashboard', token_sha256: String(row.sha) } as never);
    expect(r).toMatchObject({ ok: true, result: { label: 'Approved: open and paste' } });
    expect(ports.telegram.edits.at(-1)?.card).toMatchObject({ allowed_verbs: ['posted', 'reject'], link: { label: 'Open on Techpilot' } });
    expect(queue.sent).toEqual([]);
    expect(ports.mailer.sent).toEqual([]);
  });

  const waiting = () => sqlite.rows("SELECT count(*) AS n FROM agent_runs WHERE agent = 'drafts' AND status = 'waiting_human'")[0].n;

  it('a later deadline reaches a waiting card, and brings back a card that the old deadline had closed', async () => {
    await store(request(1, { deadline: '2026-12-28' }), request(2, { deadline: '2026-12-29' }));
    await morning();
    await store(request(2, { deadline: '2027-01-20' }));
    setNow('2026-12-29T05:40:00Z');
    await morning('2026-12-29');
    expect(detail(await draftOf(2), 'Deadline')).toBe('2027-01-20');
    expect((await draftOf(1)).status).toBe('expired');
    await store(request(1, { deadline: '2027-01-20' }));
    setNow('2026-12-30T05:40:00Z');
    await morning('2026-12-30');
    const d = await draftOf(1);
    expect(d).toMatchObject({ status: 'pending', finished_at: null, version: 2 });
    expect(detail(d, 'Deadline')).toBe('2027-01-20');
    expect(ports.telegram.cards.at(-1)!.card).toMatchObject({ allowed_verbs: ['approve', 'edit', 'reject'] });
    expect(ports.telegram.cards.at(-1)!.card.lines[0].value).toBe('The deadline has changed');
    expect(waiting()).toBe(2);
    // The card that came back can be decided, and is not shown again.
    const run = sqlite.rows(`SELECT id, approval_token_sha256 AS sha FROM agent_runs WHERE id = '${d.agent_run_id}'`)[0];
    expect(await decide(env, ports as never, { run_id: String(run.id), verb: 'reject', actor: ACTOR, channel: 'dashboard', token_sha256: String(run.sha) } as never)).toMatchObject({ ok: true });
    await store(request(1, { deadline: '2027-02-20' }));
    setNow('2026-12-31T05:40:00Z');
    await morning('2026-12-31');
    expect((await draftOf(1)).status).toBe('rejected');
  });

  it('a card nobody answered stays closed when only the deadline moves; one that got no card out is finished', async () => {
    await store(request(1));
    await morning();
    const at = new Date(MORNING + DRAFT_TTL_MS + 60_000).toISOString();
    setNow(at);
    await expireDrafts(ports as never, new Date(at));
    await store(request(1, { deadline: '2027-01-20' }));
    setNow('2027-01-05T05:40:00Z');
    await morning('2027-01-05');
    expect((await draftOf(1)).status).toBe('expired');
    // Closed by its deadline, then extended, while Telegram and the run table fail once.
    await ports.db.update('techpilot_rfqs', { deadline: '2027-02-20' }, { filters: [['request_number', 'eq', 'TP-1000001']] });
    const d = await draftOf(1);
    await ports.db.update('drafts', { details: d.details.map((x) => (x.label === 'Deadline' ? { ...x, value: '2027-01-01' } : x)) }, { filters: [['id', 'eq', d.id]] });
    const real = ports.db.update.bind(ports.db);
    const broken = vi.spyOn(ports.db, 'update').mockImplementation((async (table: string, patch: Record<string, unknown>, ...a: unknown[]) => {
      if (table === 'agent_runs' && patch.approval_token_sha256) throw new Error('down');
      return (real as (...x: unknown[]) => unknown)(table, patch, ...a);
    }) as never);
    setNow('2027-01-06T05:40:00Z');
    await morning('2027-01-06');
    broken.mockRestore();
    expect([(await draftOf(1)).status, waiting()]).toEqual(['pending', 0]);
    setNow('2027-01-07T05:40:00Z');
    await morning('2027-01-07');
    expect([(await draftOf(1)).status, waiting()]).toEqual(['pending', 1]);
  });

  it('no link in the mail: the button opens the marketplace and the card says what to search for', async () => {
    await store(request(1, { url: null }));
    await morning();
    expect(await draftOf(1)).toMatchObject({ target_url: 'https://www.techpilot.com/' });
    expect(detail(await draftOf(1), 'Link')).toContain('search for the request number');
  });
});

describe('the draft cost', () => {
  const answer = async (cost: number, days = 10) => {
    const { rfq_id, created } = (await requestOfDraft(ports as never, (await draftOf(1)).id))!;
    const ask = crypto.randomUUID();
    const part = (await ports.db.select<{ parts_details: Array<{ id: string }> }>('rfqs', { filters: [['id', 'eq', rfq_id]], limit: 1 }))[0].parts_details[0];
    await ports.db.insert('partner_cost_requests', { id: ask, tenant_id: TENANT, rfq_id, partner_id: PARTNER, status: 'sent', content: { v: 1, reference: 'x', files: [], lines: [] }, expires_at: '2027-02-01T00:00:00Z', sent_at: '2026-12-28T06:00:00Z' });
    expect(await submit(env, ports as never, (await getPartnerCost(ports.db, ask))!, [{ line_no: 1, part_id: part.id, cannot_make: false, costs: [{ quantity: 100, unit_cost: cost }], lead_time_days: days, note: '' }])).toBe(true);
    return { rfq_id, created };
  };
  beforeEach(async () => {
    await ports.db.insert('production_partners', { id: PARTNER, company_name: 'Sample Metal Shop', contact_name: 'Pat', email: 'shop@partner.test', country: 'Greece', active: true });
    await store(request(1));
    await morning();
  });

  it('one request per card, with the next free number, no address and the source techpilot', async () => {
    await ports.db.insert('rfqs', { rfq_number: 'RFQ-28122026-4', company_name: 'Muster', status: 'draft', due_date: '2027-01-10T00:00:00Z' });
    const id = (await draftOf(1)).id;
    const made = await requestOfDraft(ports as never, id);
    expect(made).toMatchObject({ created: true });
    expect(await requestOfDraft(ports as never, id)).toEqual({ ...made, created: false });
    const rfq = sqlite.rows(`SELECT * FROM rfqs WHERE id = '${made!.rfq_id}'`)[0];
    expect(rfq).toMatchObject({ rfq_number: 'RFQ-28122026-5', company_name: 'Techpilot TP-1000001', source: 'techpilot', contact_email: null, customer_id: null, country: 'Germany' });
    expect(sqlite.rows('SELECT channel FROM lead_attribution')).toEqual([{ channel: 'techpilot' }]);
    expect(sqlite.rows("SELECT type FROM business_events WHERE type = 'rfq_received'")).toEqual([]);
    expect(await loadState(env, ports as never, made!.rfq_id)).toMatchObject({ lines: [{ name: expect.any(String) }] });
    expect(await requestOfDraft(ports as never, crypto.randomUUID())).toBeNull();
  });

  it('the weekly report does not count it as a request of a customer, and nobody is told to answer it', async () => {
    await requestOfDraft(ports as never, (await draftOf(1)).id);
    const w = { start: '2026-12-28T00:00:00.000Z', end: '2027-01-04T00:00:00.000Z' } as never;
    const asked = async () => (await collectAdditions(env, ports.db, w, new Date(MORNING))).needs_you.filter((n) => n.rule === 'request');
    expect([await collectPipeline(ports.db, w), await asked()]).toEqual([{ rfqs: 0, by_source: {} }, []]);
    // A notification that staff handled as a request of its own does count.
    await ports.db.insert('rfqs', { rfq_number: 'RFQ-28122026-9', company_name: 'Muster', status: 'draft', source: 'techpilot', due_date: '2027-01-10T00:00:00Z' });
    expect(await collectPipeline(ports.db, w)).toEqual({ rfqs: 1, by_source: { techpilot: 1 } });
    expect((await asked())[0].text).toContain('RFQ-28122026-9');
  });

  it('a partner cost with the margin rule makes the price; cost and margin stay out of the text', async () => {
    await saveMargin(ports as never, TENANT, null, { margin_percent: 30, min_order_value: null, currency: 'EUR' });
    await answer(7);
    const d = await draftOf(1);
    expect(detail(d, 'Draft cost')).toBe('7.00 EUR each for 100 pcs; 10 working days; margin 30 %, price 10.00 EUR each');
    expect(d.body).toContain('EINZELPREIS: 10.00 EUR');
    expect(d.body).not.toMatch(/7\.00|30|margin|cost/i);
    expect(d.version).toBe(2);
    const card = ports.telegram.cards.at(-1)!.card;
    expect(card.lines.find((l) => l.label === 'Draft cost')?.value).toContain('7.00 EUR');
    // Looking again changes nothing.
    setNow('2026-12-29T05:40:00Z');
    await morning('2026-12-29');
    expect((await draftOf(1)).version).toBe(2);
  });

  it('a cost that arrives after the card has expired brings the card back while the request is open', async () => {
    await requestOfDraft(ports as never, (await draftOf(1)).id);
    setNow('2027-01-04T06:00:00Z');
    expect(await expireDrafts(ports as never, new Date('2027-01-04T06:00:00Z'))).toBe(1);
    setNow('2027-01-05T10:00:00Z');
    const n = ports.telegram.cards.length;
    await answer(7);
    const d = await draftOf(1);
    expect(d).toMatchObject({ status: 'pending', version: 2 });
    expect(Date.parse(d.expires_at)).toBeGreaterThan(Date.parse('2027-01-12T00:00:00Z'));
    expect(detail(d, 'Draft cost')).toContain('7.00 EUR');
    expect(ports.telegram.cards).toHaveLength(n + 1);
    expect(ports.telegram.cards.at(-1)!.card.lines[0].value).toBe('The cost has changed');
    // Another answer after the deadline changes nothing on a closed card.
    setNow('2027-01-16T05:40:00Z');
    await morning('2027-01-16');
    await answer(8);
    expect((await draftOf(1)).status).toBe('expired');
  });

  it('a cost without a margin rule: no price is made up; a longer lead time leaves a gap', async () => {
    await answer(7, 40);
    const d = await draftOf(1);
    expect(detail(d, 'Draft cost')).toContain('no price: enter your margin');
    expect(d.body).toContain('EINZELPREIS: ____ EUR');
    expect(d.body).toContain('LIEFERZEIT: ____ Arbeitstage');
  });

  it('a text the owner has edited is kept', async () => {
    const d = await draftOf(1);
    await patchDraft(ports.db, d.id, { body: 'My text', version: 2, versions: [...d.versions, { v: 2, subject: null, body: 'My text', by: ACTOR, at: '2026-12-28T06:00:00Z' }] });
    await answer(7);
    const next = await draftOf(1);
    expect(next).toMatchObject({ body: 'My text', version: 3 });
    expect(detail(next, 'Draft cost')).toContain('7.00 EUR');
    expect(ports.telegram.cards.at(-1)!.card.lines[0].value).toContain('your text was kept');
  });
});
