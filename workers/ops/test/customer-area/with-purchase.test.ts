// The customer area (roadmap WP 8.1) together with the purchase order and VAT check (WP 8.2) and quality documents (WP 4.5):
// one order from the acceptance to the reorder, through the real data plane on the migrated schema. Whose rows somebody sees,
// what a reorder leaves behind, and the portal with every switch off. Synthetic data only.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AreaOrder, AreaOrderDetail, ReorderAnswer } from '../../../shared/src/business/customer-area';
import { documentPart, QUALITY_DOC_PART_NAMES } from '../../../shared/src/business/quality-docs';
import { surchargePartOf } from '../../../shared/src/business/quote-options';
import type { FakeKV } from '../helpers/agent-env';
import { RecordingLogger } from '../helpers/recorders';
import { call, CUSTOMER, DAY, drain, UID, world, type Who, type World } from '../orders/helpers';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

const AREA = '/functions/v1/customer-area';
const TERMS = '/functions/v1/purchase-terms';
const QUOTE = '30000000-0000-4000-8000-000000000009';
const PART = '40000000-0000-4000-8000-000000000001';
const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
const FLAGS = ['portal.customer_area', 'portal.po_terms', 'portal.vat_check', 'quote.quality_docs'] as const;
/** Nothing of the check of the VAT number, for a customer. */
const VAT_RESULT = /REGISTERED|HIDDEN|consultation|"vat|register|invalid|unanswered/i;

let w: World;
let logger: RecordingLogger;
let stop: () => void;
function flags(enabled: boolean): void {
  for (const key of FLAGS) {
    const value = key === 'portal.po_terms' ? { payment_days: 30 } : key === 'quote.quality_docs' ? { documents: ['dimensional_report'] } : {};
    (w.env.FLAGS as unknown as FakeKV).setJson(key, { enabled, value });
    w.sqlite.exec(`UPDATE feature_flags SET enabled = ${enabled ? 1 : 0}, value = '${JSON.stringify(value)}', updated_at = '${new Date(Date.now() - DAY).toISOString()}' WHERE key = '${key}'`);
  }
}
const read = async <T>(r: Response): Promise<T> => (await r.json()) as T;
const page = async (order: string, who: Who = 'customer') => call(w, 'GET', `${AREA}/order?id=${order}`, undefined, who);

/** A quote with a document line and a surcharge, accepted with a purchase order and its file. */
async function accepted(): Promise<{ order: string; file: string }> {
  expect((await call(w, 'POST', TERMS, { action: 'allow', rfq_id: QUOTE, allowed: true }, 'staff')).status).toBe(200);
  const up = await call(w, 'POST', `${TERMS}/file?rfq=${QUOTE}&name=po.pdf`, PDF, 'customer', { 'content-length': String(PDF.length) });
  const { id: file } = await read<{ id: string }>(up);
  const r = await call(w, 'POST', '/rest/v1/rpc/quote_accept', { p_rfq_id: QUOTE, p_terms: { po_number: '4500/A-7', payment_days: 30, file_id: file } }, 'customer');
  expect(r.status).toBe(200);
  const [{ order_id: order }] = await read<Array<{ order_id: string }>>(r);
  await w.queue.send({ v: 1, type: 'business-event', event_id: crypto.randomUUID(), event: 'order_created', subject_type: 'order', subject_id: order, payload: {} } as never);
  await drain(w);
  return { order, file };
}

beforeEach(async () => {
  w = await world();
  vi.stubGlobal('fetch', async (_u: unknown, init?: RequestInit) => {
    const asked = init?.body ? JSON.parse(String(init.body)) : {};
    return new Response(JSON.stringify(asked.vatNumber ? { countryCode: 'DE', vatNumber: asked.vatNumber, valid: false, name: 'REGISTERED GMBH', address: 'HIDDEN STR 1' } : { id: 'm' }), { headers: { 'content-type': 'application/json' } });
  });
  logger = new RecordingLogger();
  stop = logger.start();
  flags(true);
  w.sqlite.exec(`UPDATE customers SET user_id = '${UID.customer}', vat_tax_id = 'DE123456789' WHERE id = '${CUSTOMER}'`);
  await w.db.insert('customers', { id: '20000000-0000-4000-8000-000000000009', company_name: 'Other Ltd', email: 'stranger@example.test', user_id: UID.stranger });
  await w.db.insert('rfqs', {
    id: QUOTE, company_name: 'Example GmbH', rfq_number: 'RFQ-9', status: 'sent', customer_id: CUSTOMER, contact_email: 'buyer@example.test', currency: 'EUR', quality_docs: ['dimensional_report'],
    parts_details: [{ id: PART, product_name: 'Bracket', quantity: 5, unit_price: 10, total_price: 50, original_values: {} }, documentPart('dimensional_report', 40, 40), surchargePartOf(9)],
  });
});
afterEach(() => {
  stop();
  w.sqlite.close();
  vi.unstubAllGlobals();
  for (const line of logger.lines) expect(withoutIds(JSON.stringify(line))).not.toMatch(/example\.test|123456789|REGISTERED|HIDDEN|4500/);
});

describe('the page of an order accepted with a purchase order', () => {
  it('shows him his own number, term and file, never the result of the VAT check; staff read that on the dashboard', async () => {
    const { order, file } = await accepted();
    const text = await (await page(order)).text();
    expect(text).not.toMatch(VAT_RESULT);
    const p = JSON.parse(text) as AreaOrderDetail;
    expect(p.purchase).toEqual({ po_number: '4500/A-7', payment_days: 30, file: { id: file, name: 'po.pdf' } });
    expect(p.parts.map((x) => [x.name, x.quantity])).toEqual([['Bracket', 5]]);
    expect((await call(w, 'GET', `${TERMS}/file?file=${file}`, undefined, 'customer')).status).toBe(200);
    expect(withoutIds(await (await call(w, 'GET', `${AREA}/orders`, undefined, 'customer')).text())).not.toContain('4500');
    expect(await read(await call(w, 'GET', `${TERMS}?order=${order}`, undefined, 'staff'))).toMatchObject({ vat: { state: 'pending' }, terms: { po_number: '4500/A-7' } });
    expect((await call(w, 'GET', `${TERMS}?order=${order}`, undefined, 'customer')).status).toBe(404);
    // What was agreed stays with the order when the switch is taken back.
    (w.env.FLAGS as unknown as FakeKV).setJson('portal.po_terms', { enabled: false, value: {} });
    expect((await read<AreaOrderDetail>(await page(order))).purchase?.po_number).toBe('4500/A-7');
  });

  it('an order with the usual payment names no purchase order', async () => {
    const own = (await read<{ orders: AreaOrder[] }>(await call(w, 'GET', `${AREA}/orders`, undefined, 'customer'))).orders[0];
    expect((await read<AreaOrderDetail>(await page(own.id))).purchase).toBeNull();
  });

  it('a second customer, partners and a visitor get neither the page nor the file nor a row of the tables behind them', async () => {
    const { order, file } = await accepted();
    w.sqlite.exec(`UPDATE orders SET partner_id = (SELECT id FROM production_partners WHERE email = 'partner@example.test') WHERE id = '${order}'`);
    for (const who of ['stranger', 'partner', 'other'] as const) {
      expect((await page(order, who)).status, who).toBe(404);
      expect((await call(w, 'GET', `${TERMS}/file?file=${file}`, undefined, who)).status, who).toBe(404);
      expect((await call(w, 'POST', `${AREA}/reorder`, { order_id: order }, who)).status, who).toBe(404);
    }
    expect((await call(w, 'GET', `${AREA}/order?id=${order}`)).status).toBe(401);
    expect((await call(w, 'GET', `${TERMS}/file?file=${file}`)).status).toBe(401);
    for (const table of ['order_po_terms', 'po_files', 'customer_po_terms', 'order_vat_checks', 'vat_checks', 'quote_sent_prices', 'rfq_file_hashes', 'reorders']) {
      for (const who of ['customer', 'stranger', 'partner', undefined] as const) {
        const r = await call(w, 'GET', `/rest/v1/${table}?select=*`, undefined, who);
        expect(r.ok ? await r.json() : [], `${table}, ${who ?? 'visitor'}`).toEqual([]);
        expect((await call(w, 'POST', `/rest/v1/${table}`, { po_number: 'x' }, who)).ok, `${table}, ${who ?? 'visitor'}`).toBe(false);
      }
    }
    // The guard of the request refuses the mark of a document or a surcharge from the customer himself.
    w.sqlite.exec(`UPDATE rfqs SET status = 'draft', parts_details = '[]' WHERE id = '${QUOTE}'`);
    const marked = await call(w, 'PATCH', `/rest/v1/rfqs?id=eq.${QUOTE}`, { parts_details: [{ ...documentPart('dimensional_report', 0, 0) }] }, 'customer');
    expect(marked.ok).toBe(false);
  });
});

describe('Reorder of such an order', () => {
  const copy = async (order: string) => {
    const made = await read<ReorderAnswer>(await call(w, 'POST', `${AREA}/reorder`, { order_id: order, language: 'en' }, 'customer'));
    expect(made.created).toBe(true);
    return { id: made.rfq_id, row: w.sqlite.rows(`SELECT * FROM rfqs WHERE id = '${made.rfq_id}'`)[0] };
  };
  const nothingElse = (id: string, row: Record<string, unknown>) => {
    expect(withoutIds(JSON.stringify(row))).not.toMatch(/4500|payment|price|quality_document|quote_surcharge|surcharge|dimensional/i);
    expect(row.quality_docs ?? null).toBeNull();
    for (const table of ['order_po_terms', 'po_files', 'order_vat_checks', 'quote_sent_prices']) expect(w.sqlite.rows(`SELECT count(*) AS n FROM ${table} WHERE rfq_id = '${id}'`), table).toEqual([{ n: 0 }]);
  };

  it('copies the part, and neither documents, surcharge, purchase order, payment term nor the VAT result', async () => {
    const { order } = await accepted();
    const { id, row } = await copy(order);
    expect((JSON.parse(String(row.parts_details)) as Array<Record<string, unknown>>).map((p) => p.quantity)).toEqual([5]);
    nothingElse(id, row);
    // The new quote asks again: the customer may name another purchase order, and the old file does not fit.
    w.sqlite.exec(`UPDATE rfqs SET status = 'sent', parts_details = json_set(parts_details, '$[0].unit_price', 9, '$[0].total_price', 45) WHERE id = '${id}'`);
    const old = w.sqlite.rows('SELECT id FROM po_files')[0].id;
    expect((await call(w, 'POST', '/rest/v1/rpc/quote_accept', { p_rfq_id: id, p_terms: { po_number: '4501', payment_days: 30, file_id: old } }, 'customer')).ok).toBe(false);
    expect((await call(w, 'POST', '/rest/v1/rpc/quote_accept', { p_rfq_id: id, p_terms: { po_number: '4501', payment_days: 30 } }, 'customer')).status).toBe(200);
  });

  it('the same from the items when the request is gone: they carry only the names of such lines', async () => {
    const { order } = await accepted();
    w.sqlite.exec(`UPDATE orders SET rfq_id = NULL WHERE id = '${order}'`);
    expect(w.sqlite.rows(`SELECT product_name FROM order_items WHERE order_id = '${order}'`).map((i) => i.product_name)).toEqual(['Bracket', QUALITY_DOC_PART_NAMES.dimensional_report, 'Minimum order surcharge']);
    expect((await read<AreaOrderDetail>(await page(order))).parts.map((p) => p.name)).toEqual(['Bracket']);
    const { id, row } = await copy(order);
    expect(JSON.parse(String(row.parts_details))).toHaveLength(1);
    nothingElse(id, row);
  });
});

it('every switch off: the area is unknown, the acceptance is the one of today and stores nothing of the two packages', async () => {
  flags(false);
  for (const path of ['/orders', '/parts', `/order?id=${QUOTE}`]) expect((await call(w, 'GET', `${AREA}${path}`, undefined, 'customer')).status).toBe(404);
  expect(await read(await call(w, 'GET', `${TERMS}?rfq=${QUOTE}`, undefined, 'customer'))).toEqual({ po: null });
  expect(await read(await call(w, 'POST', TERMS, { action: 'check_vat', rfq_id: QUOTE, vat_id: 'DE1' }, 'customer'))).toEqual({ state: 'skip' });
  const r = await call(w, 'POST', '/rest/v1/rpc/quote_accept', { p_rfq_id: QUOTE }, 'customer');
  expect(Object.keys((await read<object[]>(r))[0]).sort()).toEqual(['created', 'order_id', 'po_number']);
  await drain(w);
  for (const table of ['order_po_terms', 'po_files', 'order_vat_checks', 'vat_checks', 'reorders', 'rfq_file_hashes']) expect(w.sqlite.rows(`SELECT count(*) AS n FROM ${table}`), table).toEqual([{ n: 0 }]);
});
