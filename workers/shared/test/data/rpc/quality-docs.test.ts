// Quality documents through the RPCs (roadmap WP 4.5): what a request may store, who may write the column, and a quote
// with documents and choices up to the order. Every value is synthetic.
import { describe, expect, it } from 'vitest';
import { documentPart, isAddedPart } from '../../../src/business/quality-docs';
import { surchargePartOf } from '../../../src/business/quote-options';
import { sha256Hex } from '../../../src/sha256';
import { addUser, ANON, attempt, makeWorld, user, type World } from './harness';

const id = (n: number) => `d5000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [UID, STAFF, CUST, RFQ, QW, P1] = [1, 2, 3, 4, 5, 6].map(id);
type Row = Record<string, unknown>;
/** The order adds Greek VAT: this customer gave neither country nor VAT number. */
const VAT = 1.24;

const switchOn = (w: World, documents: unknown = ['dimensional_report', 'material_certificate'], enabled = 1) =>
  w.exec(`UPDATE "feature_flags" SET "enabled" = ${enabled}, "value" = '${JSON.stringify({ documents })}' WHERE "key" = 'quote.quality_docs'`);
const PAYLOAD = { company_name: 'Example', country: 'DE', contact_email: 'ada@example.test', parts: [{ name: 'Bracket', quantity: 2 }] };
const submit = async (w: World, quality_docs?: unknown): Promise<Row> => {
  const [r] = (await w.rpc('create_public_rfq', { p_payload: { ...PAYLOAD, ...(quality_docs === undefined ? {} : { quality_docs }) } }, w.ctx(ANON), 'rest')) as Row[];
  return w.rows('rfqs', '"id" = ?', r.id as string)[0];
};

describe('create_public_rfq', () => {
  it('the flag is seeded off with an empty list, and then nothing is stored whatever the form sends', async () => {
    const w = makeWorld();
    expect(w.rows('feature_flags', '"key" = ?', 'quote.quality_docs')[0]).toMatchObject({ enabled: false, value: { documents: [] } });
    expect((await submit(w, ['dimensional_report'])).quality_docs).toBeNull();
    switchOn(w, ['dimensional_report'], 0);
    expect((await submit(w, ['dimensional_report'])).quality_docs).toBeNull();
    switchOn(w, []);
    expect((await submit(w, ['dimensional_report'])).quality_docs).toBeNull();
  });

  it('switched on, only confirmed kinds are kept; anything else is ignored and the request still arrives', async () => {
    const w = makeWorld();
    switchOn(w);
    expect((await submit(w, ['material_certificate', 'first_article_inspection', 'iso_9001', 'dimensional_report', { a: 1 }])).quality_docs).toEqual(['dimensional_report', 'material_certificate']);
    for (const x of [undefined, [], ['first_article_inspection'], 'dimensional_report', { 0: 'dimensional_report' }, null, 5]) expect((await submit(w, x)).quality_docs, JSON.stringify(x)).toBeNull();
  });
});

it('one request with the agreement, a drawing of the free check and documents keeps all three (WP 2.5, 10.1)', async () => {
  const w = makeWorld();
  switchOn(w);
  const token = 'T'.repeat(43);
  const at = w.now.toISOString();
  await w.insert('nda_texts', [{ id: 'nda-v1.en', text_id: 'nda-v1', language: 'en', title: 'x', body: 'x', accept_label: 'x', approved_at: at }]);
  await w.insert('nda_acceptances', [{ id: id(20), consent_id: id(21), text_version: 'nda-v1.en', name: 'Ada', company: 'Example', email: 'ada@example.test', accepted_at: at }]);
  await w.insert('drawing_checks', [{ id: id(22), token_sha256: await sha256Hex(token), day: at.slice(0, 10), ip_key: 'a', file_sha256: 'b', kind: 'pdf', language: 'en', status: 'done', run_id: id(23), created_at: at, expires_at: new Date(w.now.getTime() + 3_600_000).toISOString() }]);
  const [r] = (await w.rpc('create_public_rfq', { p_payload: { ...PAYLOAD, nda_acceptance: id(20), drawing_check: token, quality_docs: ['dimensional_report'] } }, w.ctx(ANON), 'rest')) as Row[];
  expect(w.rows('rfqs')[0]).toMatchObject({ id: r.id, quality_docs: ['dimensional_report'] });
  expect(w.rows('nda_requests')[0]).toMatchObject({ rfq_id: r.id, acceptance_id: id(20) });
  expect(w.rows('drawing_checks')[0].rfq_id).toBe(r.id);
});

// The mark hides a part from pricing and production, so only the quote may set it, whatever the flag says.
const MARKS: Row[] = [{ source: 'quality_document', document: 'certificate_of_conformance' }, { source: 'quality_document', document: 'unknown' }, { source: 'quote_surcharge' }];

it('a part sent as a document or a surcharge arrives as an ordinary part, with the flag off and on', async () => {
  const w = makeWorld();
  for (const on of [0, 1]) {
    switchOn(w, ['certificate_of_conformance'], on);
    const sent = [...MARKS.map((m) => ({ quantity: 5, original_values: { ...m, process: 'Milling' } })), { quantity: 2, original_values: { source: 'other', document: 'x' } }, { quantity: 1, original_values: null }];
    const [r] = (await w.rpc('create_public_rfq', { p_payload: { ...PAYLOAD, parts: sent } }, w.ctx(ANON), 'rest')) as Row[];
    const parts = w.rows('rfqs', '"id" = ?', r.id as string)[0].parts_details as Row[];
    expect(parts.map(isAddedPart)).toEqual([false, false, false, false, false]);
    expect(parts.map((x) => x.original_values)).toEqual([{ process: 'Milling' }, { process: 'Milling' }, { process: 'Milling' }, { source: 'other', document: 'x' }, null]);
    expect(parts.map((x) => x.quantity)).toEqual([5, 5, 5, 2, 1]);
  }
});

it('a customer cannot write such a part into a request; an ordinary part and an unchanged write-back pass', async () => {
  const w = await quoted();
  const stored = w.rows('rfqs')[0].parts_details as Row[];
  for (const m of MARKS) {
    const parts_details = [{ id: P1, quantity: 5, original_values: m }];
    expect(await attempt(() => w.update('rfqs', { parts_details }, { id: RFQ }, customer(w)))).toMatchObject({ error: { code: '42501' } });
    expect(await attempt(() => w.insert('rfqs', [{ company_name: 'Cust', customer_id: CUST, parts_details }], customer(w)))).toMatchObject({ error: { code: '42501' } });
  }
  expect(w.rows('rfqs')[0].parts_details).toEqual(stored);
  await w.update('rfqs', { parts_details: stored }, { id: RFQ }, customer(w));
  await w.update('rfqs', { parts_details: [{ id: P1, quantity: 5, original_values: { process: 'Milling' } }] }, { id: RFQ }, customer(w));
  expect(w.rows('rfqs')[0].parts_details).toMatchObject([{ id: P1, quantity: 5 }]);
});

async function quoted(options = false): Promise<World> {
  const w = makeWorld();
  addUser(w, UID, 'cust@example.test', ['customer']);
  addUser(w, STAFF, 'staff@example.test', ['sales_rep']);
  await w.insert('customers', [{ id: CUST, email: 'cust@example.test', company_name: 'Cust', user_id: UID, status: 'active' }]);
  const line = (line_no: number, part_id: string, qty: number, unit_price: number, more: Row = {}) => ({ line_no, part_id, product_name: 'x', qty, unit_price, line_total: qty * unit_price, ...more });
  const doc = documentPart('dimensional_report', 40, 40);
  const lines = [
    line(1, P1, 10, 10, options ? { options: { offered: true, edited: false, calculator: [], breaks: [{ qty: 20, unit_price: 9, typed: false, calculator: null }], express: { offered: true, factor: 1.5, rule_id: 'r', days: 7, typed: [] } } } : {}),
    line(2, doc.id as string, 1, 40, { document: 'dimensional_report' }),
  ];
  await w.insert('rfqs', [{
    id: RFQ, company_name: 'Cust', rfq_number: 'RFQ-06122026-9', status: 'sent', customer_id: CUST, shipping_cost: 35, currency: 'EUR', total_amount: 235, quality_docs: ['dimensional_report'],
    parts_details: [{ id: P1, product_name: 'Bracket', quantity: 10, unit_price: 10, total_price: 100 }, doc, surchargePartOf(60)],
  }]);
  await w.insert('quote_workflows', [{
    id: QW, rfq_id: RFQ, quote_version: 1, workflow_instance_id: `quote-${RFQ}-v1`, status: 'sent', currency: 'EUR', total_amount: 235, sent_at: w.now.toISOString(), offer_date: w.now.toISOString().slice(0, 10), quote_pdf_r2_key: `quotes/${RFQ}/v1/quote.pdf`,
    pricing: { v: options ? 2 : 1, currency: 'EUR', lines, subtotal: 140, min_order_surcharge: 60, shipping: 35, total_net: 235, complete: true, basis: { min_order_value: 200, shipping_flat: 35 }, documents: { available: [{ kind: 'dimensional_report', unit_price: 40, rule_id: 'rule-secret' }], requested: ['dimensional_report'] } },
  }]);
  return w;
}
const customer = (w: World) => w.ctx(user(UID, 'cust@example.test'), { customerIds: [CUST] });
const items = (w: World) => w.rows('order_items').map((i) => [i.product_name, i.quantity, i.total_price]).sort();

it('a customer cannot change what was asked for; staff can', async () => {
  const w = await quoted();
  expect(await attempt(() => w.update('rfqs', { quality_docs: ['material_certificate'] }, { id: RFQ }, customer(w)))).toMatchObject({ error: {} });
  expect(w.rows('rfqs')[0].quality_docs).toEqual(['dimensional_report']);
  await w.update('rfqs', { quality_docs: ['material_certificate'] }, { id: RFQ }, w.ctx(user(STAFF, 'staff@example.test'), { staff: true, roles: ['sales_rep'] }));
  expect(w.rows('rfqs')[0].quality_docs).toEqual(['material_certificate']);
});

describe('up to the order', () => {
  it('a plain quote: the document is an item of the order at the price of the quote', async () => {
    const w = await quoted();
    await w.rpc('quote_accept', { p_rfq_id: RFQ }, customer(w), 'rest');
    expect(items(w)).toEqual([['Bracket', 10, 100], ['Dimensional report with photos', 1, 40], ['Minimum order surcharge', 1, 60]]);
    expect(w.rows('orders')[0].total_amount).toBeCloseTo(235 * VAT, 2);
  });

  it('a quote with choices: the document is one fixed line, keeps its marks, and never sets the working days', async () => {
    const w = await quoted(true);
    const [offer] = (await w.rpc('my_quote_offer', { p_rfq_id: RFQ }, customer(w), 'rest')) as Array<{ options: { lines: Row[] } }>;
    expect(offer.options.lines[1]).toMatchObject({ line_no: 2, qty: 1, options: [{ qty: 1, speed: 'standard', unit_price: 40, line_total: 40, days: 0 }] });
    expect(JSON.stringify(offer)).not.toContain('rule-secret');
    const p_choice = { quote_version: 1, lines: [{ line_no: 1, qty: 20, speed: 'express' }, { line_no: 2, qty: 1, speed: 'standard' }] };
    await w.rpc('quote_accept', { p_rfq_id: RFQ, p_choice }, customer(w), 'rest');
    // 20 x 13.50 + 40 = 310, above the minimum of 200; shipping 35
    expect(items(w)).toEqual([['Bracket', 20, 270], ['Dimensional report with photos', 1, 40]]);
    expect(w.rows('orders')[0].total_amount).toBeCloseTo(345 * VAT, 2);
    const parts = w.rows('rfqs')[0].parts_details as Row[];
    expect(parts.map(isAddedPart)).toEqual([false, true]);
  });
});
