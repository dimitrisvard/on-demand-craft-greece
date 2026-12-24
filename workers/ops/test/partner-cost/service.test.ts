// "Ask partner for cost" over the real engine and the migrated schema (roadmap WP 4.1): asking, the page a partner gets,
// his answer, the quote draft, the reminder and the switch. Customers, partners and prices are invented.

import { sample } from '../../../shared/test/helpers/pictures';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPartnerCostState, isPartnerSampleResult, type PartnerAskBody, type PartnerCostState } from '../../../shared/src/business/partner-cost';
import type { OpsCall, Principal } from '../../../shared/src/http/rpc';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { dispatcherTick } from '../../src/cron/dispatcher';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import { answeredLineCosts, getPartnerCost, type PartnerCostRow } from '../../src/db/repos/partner-costs';
import type { OpsEnv, OpsHono } from '../../src/env';
import { addPartnerCosts } from '../../src/partner-cost/quote';
import { ask, cancel, loadState, sendReminders, submit } from '../../src/partner-cost/service';
import { partnerToken } from '../../src/partner-cost/token';
import type { Ports } from '../../src/ports/index';
import type { PricingV1 } from '../../src/pricing/types';
import { AGENT_ROUTE, createAgentHandler } from '../../src/routes/agent';
import { partnerPage } from '../../src/routes/partner-cost';
import { agentBindings, agentPorts, FakeKV, type AgentTestPorts } from '../helpers/agent-env';
import { opsCall, opsEnv, STAFF } from '../helpers/ops';

const id = (n: number) => `d1000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [RFQ, PARTNER, SECOND, FILE, SHARED, ASK, WF, P1, P2] = [1, 2, 3, 4, 5, 6, 7, 11, 12].map(id);
const TENANT = '00000000-0000-0000-0000-000000000001';
const HOUR = 3_600_000;

let sqlite: SqliteD1;
let kv: FakeKV;
let env: OpsEnv;
let db: Db;
let test: AgentTestPorts;
let ports: Ports;
let now: number;

const flag = (enabled: boolean) => kv.setJson('quote.partner_cost_link', { enabled, mode: 'auto', value: {}, rev: 2 });

beforeEach(async () => {
  now = Date.now();
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  env = { ...opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48), AGENT_APPROVAL_SECRET: 'approval-test-value' }), DB: sqlite.d1 } as OpsEnv;
  db = dbFromEnv(env as never);
  test = { ...agentPorts(), db } as unknown as AgentTestPorts;
  test.clock.now = () => new Date(now);
  ports = test as unknown as Ports;
  flag(true);
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);

  await db.insert('production_partners', [
    { id: PARTNER, company_name: 'Example Metal Shop', contact_name: 'Pat', email: 'shop@partner.test', country: 'Greece', active: true, specializations: ['sheet metal'] },
    { id: SECOND, company_name: 'Second Shop', contact_name: 'Sam', email: 'second@partner.test', country: 'Germany', active: true },
  ]);
  await db.insert('rfqs', {
    id: RFQ, tenant_id: TENANT, rfq_number: 'RFQ-TEST-1', status: 'pending', version: 1, company_name: 'Muster Maschinenbau GmbH', contact_first_name: 'Ada', contact_last_name: 'Example', contact_email: 'ada@customer.test',
    parts_details: [
      { id: P1, product_name: 'Bracket', description: 'Please under 4 EUR. Ada', quantity: 50, original_values: { manufacturingProcess: 'sheet-metal', material: 'S235', thickness: 3 } },
      { id: P2, product_name: 'Cover Muster Maschinenbau', description: '', quantity: 10, original_values: { manufacturingProcess: 'sheet-metal', material: 'DC01', thickness: 1 } },
    ],
  });
  await db.insert('rfq_files', [
    { id: FILE, rfq_id: RFQ, file_name: 'Muster_Bracket.pdf', file_path: 'a/Muster_Bracket.pdf', file_type: 'application/pdf', file_size: 3, part_id: P1 },
    { id: SHARED, rfq_id: RFQ, file_name: 'all.step', file_path: 'a/all.step', file_type: '', file_size: 3 },
    { id: id(8), rfq_id: RFQ, file_name: 'lost.pdf', file_path: 'a/lost.pdf', file_type: 'application/pdf', file_size: 3 },
  ]);
  await test.bucket.put('rfq/a/Muster_Bracket.pdf', 'pdf');
  await test.bucket.put('rfq/a/all.step', 'step');
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

const bodyFrom = (s: PartnerCostState, o: Partial<PartnerAskBody> = {}): PartnerAskBody => ({
  v: 1, op: 'ask', id: ASK, rfq_id: RFQ, partner_id: PARTNER, language: 'el', remind: true, files_checked: true,
  lines: s.lines.map(({ customer_text: _c, process: _p, files, ...l }) => ({ ...l, files: files.map((f) => f.id) })) as PartnerAskBody['lines'],
  files: s.files.map((f) => f.id),
  ...o,
});
const state = async () => (await loadState(env, ports, RFQ)) as PartnerCostState;
const page = async (path = '', init: RequestInit = {}, requestId = ASK) =>
  partnerPage(new Request(`https://www.micronshub.eu/partner-cost-page/${await partnerToken(env.AGENT_APPROVAL_SECRET as string, { kind: 'request', id: requestId })}${path}`, init), env, ports);
const answer = (fields: Record<string, string>, requestId = ASK) => page('', { method: 'POST', body: new URLSearchParams(fields).toString() }, requestId);
const GOOD = { c_1_0: '3,20', t_1: '6', n_1: 'Laser and bend', x_2: '1' };

describe('what staff can ask', () => {
  it('offers the lines, the files we hold and a partner; the customer name is taken out', async () => {
    const s = await state();
    expect(s.enabled).toBe(true);
    expect(s.partners.map((p) => [p.name, p.language, p.has_address]).sort()).toEqual([['Example Metal Shop', 'el', true], ['Second Shop', 'de', true]]);
    expect(s.lines.map((l) => [l.line_no, l.name, l.quantities, l.files.map((f) => f.label)])).toEqual([[1, 'Bracket', [50], ['Muster_Bracket.pdf']], [2, 'Part 2', [10], []]]);
    expect(s.lines[0].customer_text).toContain('under 4 EUR');
    expect(s.files.map((f) => f.label)).toEqual(['all.step']);
    expect(s.mails.el.text).toContain('RFQ-TEST-1');
    expect(await loadState(env, ports, id(99))).toBeNull();
  });
});

describe('asking', () => {
  it('sends one mail with the link, stores neither address nor link, and a second press sends nothing', async () => {
    const body = bodyFrom(await state());
    expect(await ask(env, ports, body, null)).toEqual({ ok: true, done: { v: 1, ok: true, id: ASK, status: 'sent' } });
    expect(await ask(env, ports, body, null)).toMatchObject({ ok: true, done: { status: 'sent' } });
    expect(test.mailer.sent).toHaveLength(1);
    const mail = JSON.stringify(test.mailer.sent[0]);
    expect(mail).toContain('shop@partner.test');
    expect(mail).toContain(`/partner/cost/${await partnerToken(env.AGENT_APPROVAL_SECRET as string, { kind: 'request', id: ASK })}`);
    expect(mail).not.toMatch(/Muster|Ada|customer\.test|under 4/);
    const row = JSON.stringify(sqlite.rows('SELECT * FROM partner_cost_requests'));
    expect(row).not.toMatch(/partner\.test|partner\/cost|under 4|customer\.test/);
  });

  it.each<[string, (b: PartnerAskBody) => PartnerAskBody, unknown]>([
    ['a customer name', (b) => ({ ...b, lines: [{ ...b.lines[0], note: 'for Muster Maschinenbau' }] }), { error: 'needs_first', needs: ["Line 1: take the customer's name out of the text."] }],
    ['a contact', (b) => ({ ...b, lines: [{ ...b.lines[0], note: 'ask ada@customer.test' }] }), { error: 'needs_first', needs: [expect.stringContaining('Line 1')] }],
    ['files nobody looked at', (b) => ({ ...b, files_checked: false }), { error: 'needs_first', needs: [expect.stringContaining('Look at the files')] }],
    ['a line that does not exist', (b) => ({ ...b, lines: [{ ...b.lines[0], line_no: 7 }] }), { error: 'bad_request' }],
    ['a file of another line', (b) => ({ ...b, lines: [{ ...b.lines[1], files: [FILE] }] }), { error: 'bad_request' }],
    ['an unknown partner', (b) => ({ ...b, partner_id: id(98) }), { error: 'not_found' }],
  ])('refuses %s and sends nothing', async (_name, change, expected) => {
    expect(await ask(env, ports, change(bodyFrom(await state())), null)).toMatchObject(expected as object);
    expect(test.mailer.sent).toHaveLength(0);
    expect(sqlite.rows('SELECT id FROM partner_cost_requests')).toEqual([]);
  });

  it('with the switch off nothing is sent and an open link closes', async () => {
    const body = bodyFrom(await state());
    await ask(env, ports, body, null);
    flag(false);
    expect(await ask(env, ports, { ...body, id: id(20) }, null)).toEqual({ ok: false, error: 'flag_off' });
    const res = await page();
    expect(res.status).toBe(410);
    expect(await res.text()).not.toContain('Bracket');
    expect((await page('/file/1')).status).toBe(410);
  });
});

describe('the page', () => {
  beforeEach(async () => void (await ask(env, ports, bodyFrom(await state()), null)));

  it('shows the parts in the language of the partner and never the customer', async () => {
    const res = await page();
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
    const html = await res.text();
    expect(html).toContain('<html lang="el">');
    expect(html).toContain('Bracket');
    expect(html).not.toMatch(/Muster|Ada|customer\.test|under 4|a\/all/);
    expect(await (await page('?lang=en')).text()).toContain('<html lang="en">');
  });

  it('serves only its own files, under neutral names', async () => {
    const pdf = await page('/file/1');
    expect([pdf.status, pdf.headers.get('Content-Type'), await pdf.text()]).toEqual([200, 'application/pdf', 'pdf']);
    expect((await page('/file/2')).headers.get('Content-Disposition')).toBe('attachment; filename="all-parts-file-1.step"');
    expect((await page('/file/3')).status).toBe(404);
  });

  it('a photo leaves without position and device, one that is no picture stays here', async () => {
    let nextAsk = 20;
    const open = async (n: string, body: Uint8Array) => {
      sqlite.exec(`UPDATE rfq_files SET file_name = '${n}' WHERE id = '${SHARED}'`);
      sqlite.exec('DELETE FROM partner_cost_requests');
      await test.bucket.put('rfq/a/all.step', body);
      const requestId = id(nextAsk++);
      expect(await ask(env, ports, bodyFrom(await state(), { id: requestId }), null)).toMatchObject({ ok: true });
      return page('/file/2', {}, requestId);
    };
    const photo = await open('all.jpg', sample('jpeg'));
    expect([photo.status, photo.headers.get('Content-Type'), photo.headers.get('X-Content-Type-Options')]).toEqual([200, 'image/jpeg', 'nosniff']);
    expect(new TextDecoder('latin1').decode(await photo.arrayBuffer())).not.toContain('HIDDEN');
    const heic = await open('all.heic', sample('heic'));
    expect(heic.headers.get('Content-Disposition')).toMatch(/^attachment/);
    expect(new TextDecoder('latin1').decode(await heic.arrayBuffer())).not.toContain('HIDDEN');
    expect((await open('all.jpg', new TextEncoder().encode('<html></html>'))).status).toBe(404);
  });

  it('an answer is stored for the margin rule, told once, and can be changed', async () => {
    const res = await answer(GOOD);
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toMatch(/^\/partner\/cost\/[0-9a-f]{32}-[\w-]{43}\?lang=el&sent=1$/);
    expect(await answeredLineCosts(db, RFQ)).toEqual([
      expect.objectContaining({ line_no: 1, part_id: P1, cannot_make: false, costs: [{ quantity: 50, unit_cost: 3.2 }], lead_time_days: 6, note: 'Laser and bend', partner_id: PARTNER }),
      expect.objectContaining({ line_no: 2, part_id: P2, cannot_make: true, costs: [], lead_time_days: null }),
    ]);
    expect(test.telegram.texts.map((t) => t.text)).toEqual([`Cost from Example Metal Shop for RFQ-TEST-1\n1. 50 pcs: EUR 3.2 each, 6 working days (with a note)\n2. cannot make it\nhttps://www.micronshub.eu/dashboard/requests/${RFQ}`]);
    expect(await (await page()).text()).toContain('value="3,20"');

    now += 60_000;
    await answer({ ...GOOD, c_1_0: '3,00' });
    expect((await getPartnerCost(db, ASK))?.answer_version).toBe(2);
    expect(test.telegram.texts[1].text).toMatch(/^Changed cost from/);
    expect((await state()).requests[0]).toMatchObject({ status: 'answered', partner: 'Example Metal Shop' });
  });

  it('the same answer twice, also at the same moment, is stored and told once', async () => {
    const both = await Promise.all([answer(GOOD), answer(GOOD)]);
    expect(both.map((r) => r.status)).toEqual([303, 303]);
    expect((await answer(GOOD)).status).toBe(303);
    expect((await getPartnerCost(db, ASK))?.answer_version).toBe(1);
    expect(test.telegram.texts).toHaveLength(1);
  });

  it('two posts from the same state: the same answer is a success, another one is not', async () => {
    const row = (await getPartnerCost(db, ASK)) as PartnerCostRow;
    const given = (unit_cost: number) => [{ line_no: 1, part_id: P1, cannot_make: false, costs: [{ quantity: 50, unit_cost }], lead_time_days: 6, note: '' }];
    expect(await submit(env, ports, row, given(3))).toBe(true);
    expect(await submit(env, ports, row, given(3))).toBe(true);
    expect(await submit(env, ports, row, given(4))).toBe(false);
    expect(test.telegram.texts).toHaveLength(1);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['inactive', () => db.update('production_partners', { active: false }, { filters: [['id', 'eq', PARTNER]] })],
    ['deleted', async () => sqlite.exec(`DELETE FROM production_partners WHERE id = '${PARTNER}'`)],
  ])('closes and is not reminded when the partner is %s', async (_n, change) => {
    await change();
    expect([(await page()).status, (await page('/file/1')).status, (await answer(GOOD)).status]).toEqual([410, 410, 410]);
    expect(await sendReminders(env, ports, new Date(now + 25 * HOUR))).toBe(0);
    expect(test.mailer.sent).toHaveLength(1);
  });

  it('a wrong field stores nothing', async () => {
    expect((await answer({ c_1_0: 'x', t_1: '' })).status).toBe(422);
    expect((await getPartnerCost(db, ASK))?.status).toBe('sent');
  });

  it('closes when withdrawn, after its last day, and for an unknown request', async () => {
    expect((await page('', {}, id(77))).status).toBe(410);
    now += 8 * 24 * HOUR;
    expect((await page()).status).toBe(410);
    expect((await state()).requests[0].status).toBe('expired');
    now -= 8 * 24 * HOUR;
    await answer(GOOD);
    expect(await cancel(ports, ASK)).toMatchObject({ status: 'cancelled' });
    expect((await answer(GOOD)).status).toBe(410);
    expect(await answeredLineCosts(db, RFQ)).toEqual([]);
    expect(await cancel(ports, id(77))).toBeNull();
  });
});

describe('the quote draft', () => {
  const pricing = () => ({ lines: [{ line_no: 1, part_id: P1, qty: 60, unit_price: 9.5 }, { line_no: 2, part_id: P2, qty: 10, unit_price: null }], total: 570 }) as unknown as PricingV1;
  const stored = () => JSON.parse(String(sqlite.rows('SELECT pricing FROM quote_workflows')[0].pricing)) as PricingV1;

  it('an answer fills the open draft; the price stays; a withdrawn one leaves it', async () => {
    await db.insert('quote_workflows', { id: WF, rfq_id: RFQ, tenant_id: TENANT, workflow_instance_id: `quote-${RFQ}-v1`, status: 'awaiting_approval', quote_version: 1, pricing: pricing() });
    await ask(env, ports, bodyFrom(await state()), null);
    await answer(GOOD);
    expect(stored().lines[0]).toMatchObject({ unit_price: 9.5, partner_cost: { quantity: 50, unit_cost: 3.2, lead_time_days: 6, note: 'Laser and bend', currency: 'EUR' } });
    expect(stored().lines[1]).not.toHaveProperty('partner_cost');
    await cancel(ports, ASK);
    expect(stored()).toEqual(pricing());
  });

  it('a new quote takes the cost with the switch on, and is untouched with it off', async () => {
    await ask(env, ports, bodyFrom(await state()), null);
    await answer(GOOD);
    const p = pricing();
    expect((await addPartnerCosts(env, db, RFQ, TENANT, p)).lines[0].partner_cost?.unit_cost).toBe(3.2);
    flag(false);
    expect(await addPartnerCosts(env, db, RFQ, TENANT, p)).toBe(p);
  });
});

describe('the reminder', () => {
  const tick = (hours: number) => sendReminders(env, ports, new Date(now + hours * HOUR));

  it('goes once, after 24 hours', async () => {
    await ask(env, ports, bodyFrom(await state()), null);
    expect(await tick(23)).toBe(0);
    expect(await tick(25)).toBe(1);
    expect(await tick(50)).toBe(0);
    expect(test.mailer.sent).toHaveLength(2);
    expect((await state()).requests[0]).toMatchObject({ reminded_at: expect.any(String), reminder_failed: false });
  });

  it('says when it could not be sent', async () => {
    await ask(env, ports, bodyFrom(await state()), null);
    await db.update('production_partners', { email: 'no address' }, { filters: [['id', 'eq', PARTNER]] });
    expect(await tick(25)).toBe(0);
    expect((await state()).requests[0]).toMatchObject({ status: 'sent', reminder_failed: true });
  });

  it.each<[string, () => Promise<unknown>]>([
    ['answered', () => answer(GOOD)],
    ['withdrawn', () => cancel(ports, ASK)],
    ['switched off', async () => flag(false)],
  ])('not when %s', async (_n, change) => {
    await ask(env, ports, bodyFrom(await state()), null);
    await change();
    expect(await tick(25)).toBe(0);
    expect(test.mailer.sent).toHaveLength(1);
  });

  it('not when staff took the tick away; runs in the dispatcher', async () => {
    const s = await state();
    await ask(env, ports, bodyFrom(s, { remind: false }), null);
    await ask(env, ports, bodyFrom(s, { id: id(21), partner_id: SECOND, language: 'de' }), null);
    now += 25 * HOUR;
    const report = await dispatcherTick(env, { cron: '*/10 * * * *', scheduledTime: now, noRetry() {} } as unknown as ScheduledController, { ports });
    expect(report).toMatchObject({ partner_reminders: 1 });
    expect(JSON.stringify(test.mailer.sent[2])).toContain('second@partner.test');
  });
});

describe('POST /api/agent/partner-cost', () => {
  const post = (body: unknown, principal: Principal) => {
    const a = new Hono<OpsHono>();
    a.use('*', async (c, next) => {
      c.set('call', opsCall({ endpoint: 'agent', functionUrl: '/api/agent/partner-cost', action: 'partner-cost', principal }) as OpsCall);
      await next();
    });
    a.all(AGENT_ROUTE, createAgentHandler(() => ports));
    return a.request('/api/agent/partner-cost', { method: 'POST', body: JSON.stringify(body) }, env as never);
  };
  const ADMIN: Principal = { class: 'ADMIN', uid: id(30), roles: ['admin'] };

  it('answers the shapes the dashboard accepts, to staff only; the sample address to an admin only, with the switch off', async () => {
    const load = await post({ v: 1, op: 'load', rfq_id: RFQ }, STAFF);
    expect(load.status).toBe(200);
    expect(isPartnerCostState(await load.json())).toBe(true);
    expect((await post({ v: 1, op: 'load', rfq_id: id(99) }, STAFF)).status).toBe(404);
    expect((await post({ v: 1, op: 'load', rfq_id: RFQ }, { class: 'ANON' })).status).toBe(403);
    expect((await post({ v: 1, op: 'nothing' }, STAFF)).status).toBe(400);
    const refused = await post(bodyFrom(await state(), { files_checked: false }), STAFF);
    expect([refused.status, await refused.json()]).toEqual([409, { error: 'needs_first', needs: [expect.stringContaining('Look at the files')] }]);
    flag(false);
    expect((await post({ v: 1, op: 'sample' }, STAFF)).status).toBe(403);
    const sample = await (await post({ v: 1, op: 'sample' }, ADMIN)).json();
    expect(isPartnerSampleResult(sample)).toBe(true);
    expect((sample as { url: string }).url).toMatch(/^https:\/\/www\.micronshub\.eu\/partner\/cost\/sample-[\w-]{43}$/);
  });
});
