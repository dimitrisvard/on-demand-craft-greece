// "Ask partner for cost" over the real engine and the migrated schema (roadmap WP 4.1): asking, the page a partner gets,
// his answer, the quote draft, the reminder and the switch. Customers, partners and prices are invented.

import { sample } from '../../../shared/test/helpers/pictures';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isMarginRulesState, isPartnerCostState, isPartnerSampleResult, type PartnerAskBody, type PartnerCostState } from '../../../shared/src/business/partner-cost';
import type { OpsCall, Principal } from '../../../shared/src/http/rpc';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { dispatcherTick } from '../../src/cron/dispatcher';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import { answeredLineCosts, getPartnerCost, type PartnerCostRow } from '../../src/db/repos/partner-costs';
import type { OpsEnv, OpsHono } from '../../src/env';
import { addPartnerCosts } from '../../src/partner-cost/quote';
import { loadMargin, saveMargin } from '../../src/partner-cost/margin';
import { ask, cancel, loadState, sendReminders, submit } from '../../src/partner-cost/service';
import { partnerToken } from '../../src/partner-cost/token';
import type { Ports } from '../../src/ports/index';
import type { PricingV1 } from '../../src/pricing/types';
import { AGENT_ROUTE, createAgentHandler } from '../../src/routes/agent';
import { partnerPage } from '../../src/routes/partner-cost';
import { agentBindings, agentPorts, FakeKV, type AgentTestPorts } from '../helpers/agent-env';
import { opsCall, opsEnv, STAFF } from '../helpers/ops';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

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

  // The dashboard's nesting once stored the pattern of the old service next to the STEP file, and the service drew a flat
  // pattern without checking it. A partner cuts from what he gets, so neither may reach him.
  it('never offers a flat pattern that nobody checked', async () => {
    const job = id(20);
    await db.insert('rfq_files', [
      { id: id(9), rfq_id: RFQ, file_name: 'all.dxf', file_path: 'a/all.dxf', file_type: 'application/dxf', file_size: 3, part_id: P2 },
      { id: id(10), rfq_id: RFQ, file_name: 'theirs.dxf', file_path: 'a/theirs.dxf', file_type: 'application/dxf', file_size: 3, part_id: P2 },
    ]);
    await db.insert('cad_jobs', { id: job, rfq_id: RFQ, rfq_file_id: id(10), tenant_id: TENANT, idempotency_key: `${'a'.repeat(64)}:analyse:${'b'.repeat(64)}`, job_type: 'analyse', status: 'succeeded', input_r2_key: `rfq/${RFQ}/x`, input_sha256: 'a'.repeat(64), params: {}, output_r2_keys: [`cad/${job}/output/flat.dxf`], result: { v: 1, source: 'unfold-service', flat: { width_mm: 1, height_mm: 1 } } });
    for (const key of ['rfq/a/all.dxf', 'rfq/a/theirs.dxf', `cad/${job}/output/flat.dxf`]) await test.bucket.put(key, 'dxf');
    const offered = async () => (await state()).lines[1].files.map((f) => f.label);
    expect(await offered()).toEqual(['theirs.dxf']);
    await db.update('cad_jobs', { result: { v: 1, source: 'unfold-service', flat_checked: true, flat: { width_mm: 1, height_mm: 1 } } }, { filters: [['id', 'eq', job]] });
    expect(await offered()).toEqual(['theirs.dxf', 'Our flat pattern of theirs.dxf']);

    // An open link keeps the files as they were when it was sent.
    const s = await state();
    expect(await ask(env, ports, bodyFrom(s, { lines: bodyFrom(s).lines.slice(1), files: [] }), null)).toMatchObject({ ok: true });
    const status = async () => [(await page('/file/1')).status, (await page('/file/2')).status];
    expect(await status()).toEqual([200, 200]);
    await db.update('cad_jobs', { result: { v: 1, source: 'unfold-service', flat: { width_mm: 1, height_mm: 1 } } }, { filters: [['id', 'eq', job]] });
    expect(await status()).toEqual([200, 404]);
    sqlite.exec('DELETE FROM cad_jobs');
    expect(await status()).toEqual([200, 404]);
  });

  // The quote form makes one part per dropped file: bracket.step is part 1, bracket.dxf part 2. The nesting found no DXF at part 1.
  it('nor one that has the name of a DXF the customer sent for another part', async () => {
    const [{ parts_details }] = sqlite.rows(`SELECT parts_details FROM rfqs WHERE id = '${RFQ}'`);
    const files: Record<string, string[]> = { [P1]: ['bracket.step'], [P2]: ['bracket.dxf'] };
    const parts = (JSON.parse(String(parts_details)) as Array<{ id: string; original_values: object }>).map((p) => ({ ...p, original_values: { ...p.original_values, files: files[p.id] } }));
    await db.update('rfqs', { parts_details: parts }, { filters: [['id', 'eq', RFQ]] });
    const row = (n: number, part_id: string, path: string) => ({ id: id(n), rfq_id: RFQ, file_name: path.slice(2), file_path: `${part_id}/${path}`, file_type: 'application/dxf', file_size: 3, part_id });
    await db.insert('rfq_files', [{ ...row(9, P1, 'a/bracket.step'), file_type: '' }, row(10, P1, 'a/bracket.dxf'), row(13, P2, 'b/bracket.dxf')]);
    for (const [part, path] of [[P1, 'a/bracket.step'], [P1, 'a/bracket.dxf'], [P2, 'b/bracket.dxf']]) await test.bucket.put(`rfq/${part}/${path}`, 'x');
    expect((await state()).lines.map((l) => l.files.map((f) => f.label))).toEqual([['Muster_Bracket.pdf', 'bracket.step'], ['bracket.dxf']]);
  });

  it('nor one of a model that was replaced since: its name is only with the part', async () => {
    await db.insert('rfq_files', { id: id(9), rfq_id: RFQ, file_name: 'old.dxf', file_path: 'a/old.dxf', file_type: 'application/dxf', file_size: 3, part_id: P2 });
    await test.bucket.put('rfq/a/old.dxf', 'dxf');
    const [{ parts_details }] = sqlite.rows(`SELECT parts_details FROM rfqs WHERE id = '${RFQ}'`);
    const parts = JSON.parse(String(parts_details)) as Array<Record<string, unknown>>;
    const labels = async () => (await state()).lines[1].files.map((f) => f.label);
    expect(await labels()).toEqual(['old.dxf']);
    await db.update('rfqs', { parts_details: parts.map((p) => (p.id === P2 ? { ...p, original_values: { ...(p.original_values as object), files: ['old.step'] } } : p)) }, { filters: [['id', 'eq', RFQ]] });
    expect(await labels()).toEqual([]);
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
    ['an applicant (WP 9.5)', (b) => {
      sqlite.exec(`INSERT INTO production_partners (id, company_name, contact_name, email, active, status) VALUES ('${id(97)}', 'A', 'B', 'a@applicant.test', 0, 'applicant')`);
      return { ...b, partner_id: id(97) };
    }, { error: 'not_found' }],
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

describe('quality documents (roadmap WP 4.5)', () => {
  const docs = (enabled: boolean, documents = ['dimensional_report', 'material_certificate']) => kv.setJson('quote.quality_docs', { enabled, value: { documents }, rev: 1 });

  it('switched off: neither the dialog nor the page knows them, and a body that names one is refused', async () => {
    sqlite.exec(`UPDATE rfqs SET quality_docs = '["dimensional_report"]'`);
    const s = await state();
    expect(s).not.toHaveProperty('documents');
    expect(await ask(env, ports, bodyFrom(s, { documents: ['dimensional_report'] }), null)).toMatchObject({ ok: false, error: 'bad_request' });
    expect(await ask(env, ports, bodyFrom(s), null)).toMatchObject({ ok: true });
    expect(await (await page('?lang=en')).text()).not.toContain('Dimensional report');
    expect(JSON.stringify(sqlite.rows('SELECT content FROM partner_cost_requests'))).not.toContain('documents');
  });

  it('the partner reads which documents to supply, in his language, and neither customer nor price', async () => {
    docs(true);
    sqlite.exec(`UPDATE rfqs SET quality_docs = '["dimensional_report","first_article_inspection"]'`);
    const s = await state();
    expect(isPartnerCostState(s)).toBe(true);
    expect(s.documents).toEqual({ available: ['dimensional_report', 'material_certificate'], requested: ['dimensional_report'] });
    expect(await ask(env, ports, bodyFrom(s, { documents: ['first_article_inspection'] }), null)).toMatchObject({ ok: false, error: 'bad_request' });
    expect(await ask(env, ports, bodyFrom(s, { documents: ['dimensional_report'] }), null)).toMatchObject({ ok: true });
    const html = await (await page('?lang=en')).text();
    expect(html).toContain('Dimensional report with photos');
    expect(html).not.toContain('Material document');
    expect(html).not.toMatch(/Muster|Ada|customer\.test|under 4|EUR 4/);
    expect(await (await page()).text()).toContain('<html lang="el">');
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
    ['only an applicant (WP 9.5)', async () => sqlite.exec(`UPDATE production_partners SET active = 0, status = 'applicant' WHERE id = '${PARTNER}'`)],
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
    expect((await addPartnerCosts(env, db, RFQ, TENANT, p, new Date(now))).lines[0].partner_cost?.unit_cost).toBe(3.2);
    flag(false);
    expect(await addPartnerCosts(env, db, RFQ, TENANT, p, new Date(now))).toBe(p);
  });
});

describe('the price of an open draft (roadmap WP 4.2)', () => {
  const line = (line_no: number, part_id: string, qty: number) => ({ line_no, part_id, qty, material: { text: '', grade: null, family: null, thickness_mm: null }, catalog_material_id: null, suggested_unit_price: null, unit_price: null, line_total: null, manual: true, manual_reasons: ['process_not_priced'], override: null });
  const open = () => ({ v: 1, currency: 'EUR', rules_version: 'none', lines: [line(1, P1, 50), line(2, P2, 10)], manual_lines: [1, 2], subtotal: 0, min_order_surcharge: null, shipping: 35, shipping_source: 'rule', vat: { mode: 'intra_community_notice', country: null }, total_net: null, complete: false, overrides: [], rule_warnings: [], basis: { min_order_value: null, shipping_flat: 35 } }) as unknown as PricingV1;
  const stored = () => {
    const row = sqlite.rows('SELECT pricing, total_amount FROM quote_workflows')[0];
    return { pricing: JSON.parse(String(row.pricing)) as PricingV1, total: row.total_amount };
  };
  const BOTH = { c_1_0: '7', t_1: '6', c_2_0: '3,50', t_2: '4' };

  beforeEach(async () => {
    await db.insert('quote_workflows', { id: WF, rfq_id: RFQ, tenant_id: TENANT, workflow_instance_id: `quote-${RFQ}-v1`, status: 'awaiting_approval', quote_version: 1, pricing: open() });
    await ask(env, ports, bodyFrom(await state()), null);
  });

  it('without a margin an answer changes no price', async () => {
    await answer(BOTH);
    expect(stored().pricing).toMatchObject({ manual_lines: [1, 2], complete: false });
    expect(stored().pricing).not.toHaveProperty('revision');
    expect(test.telegram.texts[0].text).not.toContain('new prices');
  });

  it('with a margin and a minimum it is priced, the revision rises with every change, and the owner is told', async () => {
    await saveMargin(ports, TENANT, null, { margin_percent: 30, min_order_value: 600, currency: 'EUR' });
    await answer(BOTH);
    expect(stored()).toMatchObject({ total: 635, pricing: { complete: true, subtotal: 550, min_order_surcharge: 50, revision: 1, lines: [{ unit_price: 10, line_total: 500 }, { unit_price: 5, line_total: 50 }] } });
    expect(test.telegram.texts[0].text).toContain('The open quote draft has new prices.');
    now += 60_000;
    await answer({ ...BOTH, n_1: 'only a note' });
    expect(stored().pricing).toMatchObject({ revision: 1, lines: [{ partner_cost: { note: 'only a note' } }, {}] });
    await cancel(ports, ASK);
    expect(stored()).toMatchObject({ total: null, pricing: { revision: 2, manual_lines: [1, 2], total_net: null } });
  });

  it('a quote that was sent is never priced again', async () => {
    await saveMargin(ports, TENANT, null, { margin_percent: 30, min_order_value: null, currency: 'EUR' });
    await db.update('quote_workflows', { status: 'sent' }, { filters: [['id', 'eq', WF]] });
    await answer(BOTH);
    expect(stored().pricing).toEqual(open());
  });

  it('the partner sees neither his price to the customer nor our margin', async () => {
    await saveMargin(ports, TENANT, null, { margin_percent: 30, min_order_value: 600, currency: 'EUR' });
    await answer(BOTH);
    const html = (await (await page('?lang=en')).text()).replace(/<style>[\s\S]*?<\/style>/, '');
    expect(html).toContain('value="3.50"');
    expect(html).not.toMatch(/margin|\b(500|600|635)\b/i);
    expect(withoutIds(JSON.stringify(test.mailer.sent))).not.toMatch(/margin|600/i);
  });
});

describe('the margin rules', () => {
  const rules = () => sqlite.rows('SELECT rule_key, value, unit, currency, process, version, is_active, updated_by FROM pricing_rules ORDER BY rule_key, version');
  const save = (margin_percent: number | null, min_order_value: number | null) => saveMargin(ports, TENANT, null, { margin_percent, min_order_value, currency: 'EUR' });

  it('nothing is proposed; a change is a new row, the old one is kept switched off; empty switches the rule off', async () => {
    expect(await loadMargin(ports, TENANT)).toEqual({ v: 1, ok: true, margin_percent: null, min_order_value: null, currency: 'EUR', special_rules: 0 });
    expect(rules()).toEqual([]);
    expect(await save(28.5, 120)).toMatchObject({ margin_percent: 28.5, min_order_value: 120 });
    await save(28.5, 120);
    expect(rules()).toHaveLength(2);
    expect(await save(0, 120)).toMatchObject({ margin_percent: 0, min_order_value: 120 });
    expect(rules().map((r) => [r.rule_key, r.value, r.unit, r.currency, r.process, r.version, r.is_active])).toEqual([
      ['margin_on_partner_cost', 28.5, 'pct', 'EUR', 'global', 1, 0],
      ['margin_on_partner_cost', 0, 'pct', 'EUR', 'global', 2, 1],
      ['min_order_value', 120, 'EUR', 'EUR', 'global', 1, 1],
    ]);
    expect(await save(null, null)).toMatchObject({ margin_percent: null, min_order_value: null });
    expect(rules().every((r) => r.is_active === 0)).toBe(true);
    expect(await save(28.5, null)).toMatchObject({ margin_percent: 28.5 });
  });

  it('rows for a quantity or another date are counted and left alone', async () => {
    const row = { tenant_id: TENANT, process: 'global', rule_key: 'margin_on_partner_cost', unit: 'pct', currency: 'EUR', version: 1, valid_from: '2026-01-01' };
    await db.insert('pricing_rules', [{ ...row, value: 15, qty_min: 100 }, { ...row, value: 40, version: 2, valid_from: '2099-01-01' }]);
    expect(await save(30, null)).toMatchObject({ margin_percent: 30, special_rules: 2 });
    expect(rules().map((r) => [r.value, r.is_active])).toEqual([[15, 1], [40, 1], [30, 1]]);
  });

  it('two people at the same moment: one of them is told', async () => {
    const results = await Promise.all([save(30, null), save(35, null)]);
    expect(rules().filter((r) => r.is_active === 1)).toHaveLength(1);
    expect(results.filter((r) => r === 'stale').length).toBeLessThanOrEqual(1);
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
    const rules = { v: 1, op: 'save_margin', margin_percent: 30, min_order_value: 100, currency: 'EUR' };
    for (const body of [{ v: 1, op: 'margin' }, rules]) for (const who of [STAFF, { class: 'ANON' } as Principal]) expect((await post(body, who)).status).toBe(403);
    expect((await post({ ...rules, margin_percent: 100 }, ADMIN)).status).toBe(400);
    expect(sqlite.rows('SELECT id FROM pricing_rules')).toEqual([]);
    await db.insert('auth_users', { id: id(30), email: 'admin@example.test', encrypted_password: 'x' });
    const saved = await (await post(rules, ADMIN)).json();
    expect(isMarginRulesState(saved)).toBe(true);
    expect(await (await post({ v: 1, op: 'margin' }, ADMIN)).json()).toEqual(saved);
    expect((sample as { url: string }).url).toMatch(/^https:\/\/www\.micronshub\.eu\/partner\/cost\/sample-[\w-]{43}$/);
  });
});
