// The VAT check and the purchase order around an acceptance (roadmap WP 8.2) on the migrated schema, through the real data
// plane, the real consumer and the dispatcher jobs. The EU register is a stand-in with the answers its test service gives.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sample } from '../../../shared/test/helpers/pictures';
import { orderFacts } from '../../src/orders/facts';
import { mailHtml, orderMailText } from '../../src/orders/text';
import { cleanPurchases } from '../../src/vat/cleanup';
import { flaggedOrders, RETRY_MINUTES, sweepVat } from '../../src/vat/index';
import { askVies, VIES_URL } from '../../src/vat/vies';
import type { FakeKV } from '../helpers/agent-env';
import { RecordingLogger } from '../helpers/recorders';
import { call, CUSTOMER, DAY, drain, flagOn as mailsOn, ORDER, RFQ, UID, world, type Who, type World } from '../orders/helpers';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

const FN = '/functions/v1/purchase-terms';
const QUOTE = '30000000-0000-4000-8000-000000000002';
const NUMBER = 'DE123456789';
let w: World;
let logger: RecordingLogger;
let stop: () => void;
/** What the register answers; the questions it got. */
let register: Record<string, unknown> | (() => Response);
let asked: Array<Record<string, unknown>>;

const VALID = { countryCode: 'DE', vatNumber: '123456789', valid: true, requestIdentifier: '', name: 'REGISTERED GMBH', address: 'HIDDEN STR 1\n12345 TOWN' };
const INVALID = { countryCode: 'DE', vatNumber: '123456789', valid: false, requestIdentifier: '', name: '---', address: '---' };
const failure = (error: string) => ({ actionSucceed: false, errorWrappers: [{ error }] });
const kv = () => w.env.FLAGS as unknown as FakeKV;
function flag(name: 'vat_check' | 'po_terms', enabled = true, value: Record<string, unknown> = {}): void {
  kv().setJson(`portal.${name}`, { enabled, value });
  w.sqlite.exec(`UPDATE feature_flags SET enabled = ${enabled ? 1 : 0}, value = '${JSON.stringify(value)}', updated_at = '${new Date(Date.now() - 2 * DAY).toISOString()}' WHERE key = 'portal.${name}'`);
}
const post = (body: Record<string, unknown>, who: Who = 'customer') => call(w, 'POST', FN, body, who);
const check = async (vat_id?: string, country?: string, who: Who = 'customer') => ((await (await post({ action: 'check_vat', rfq_id: QUOTE, vat_id, country }, who)).json()) as { state?: string }).state;
const rows = (table: string) => w.sqlite.rows(`SELECT * FROM ${table}`);
const created = (id = ORDER) => w.queue.send({ v: 1, type: 'business-event', event_id: crypto.randomUUID(), event: 'order_created', subject_type: 'order', subject_id: id, payload: {} } as never);

beforeEach(async () => {
  w = await world();
  w.sqlite.exec(`UPDATE customers SET user_id = '${UID.customer}', vat_tax_id = '${NUMBER}' WHERE id = '${CUSTOMER}'`);
  await w.db.insert('rfqs', { id: QUOTE, company_name: 'Example GmbH', rfq_number: 'RFQ-2', status: 'sent', customer_id: CUSTOMER, contact_email: 'buyer@example.test', parts_details: [{ product_name: 'Bracket', quantity: 5, unit_price: 10, total_price: 50 }] });
  logger = new RecordingLogger();
  stop = logger.start();
  register = VALID;
  asked = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe(VIES_URL);
    asked.push(JSON.parse(String(init.body)));
    return typeof register === 'function' ? register() : new Response(JSON.stringify(register));
  });
});
afterEach(() => {
  stop();
  w.sqlite.close();
  vi.unstubAllGlobals();
  for (const line of logger.lines) expect(withoutIds(JSON.stringify(line))).not.toMatch(/example\.test|123456789|REGISTERED|HIDDEN|4500/);
});

describe('the question to the register', () => {
  const ask = (answer: unknown) => askVies({ country: 'DE', rest: '123456789' }, null, (async () => new Response(typeof answer === 'string' ? answer : JSON.stringify(answer))) as never);

  it('only a clear answer counts; every other one is "unavailable" with a code', async () => {
    expect(await ask(VALID)).toEqual({ kind: 'valid', consultation_number: null, name: 'REGISTERED GMBH', address: 'HIDDEN STR 1\n12345 TOWN' });
    expect(await ask(INVALID)).toMatchObject({ kind: 'invalid', name: null, address: null });
    expect(await ask(failure('INVALID_INPUT'))).toMatchObject({ kind: 'invalid' });
    for (const code of ['SERVICE_UNAVAILABLE', 'MS_UNAVAILABLE', 'TIMEOUT', 'VAT_BLOCKED', 'IP_BLOCKED', 'GLOBAL_MAX_CONCURRENT_REQ', 'GLOBAL_MAX_CONCURRENT_REQ_TIME', 'MS_MAX_CONCURRENT_REQ', 'MS_MAX_CONCURRENT_REQ_TIME', 'SOMETHING_NEW']) {
      expect(await ask(failure(code)), code).toEqual({ kind: 'unavailable', code });
    }
    for (const bad of ['<html>', '[]', 'null', {}, { ...VALID, valid: 'true' }, { ...VALID, countryCode: 'FR' }, 'x'.repeat(30_000)]) expect(await ask(bad)).toMatchObject({ kind: 'unavailable' });
    expect(await askVies({ country: 'DE', rest: '1' }, null, (async () => { throw new TypeError('fetch failed'); }) as never)).toEqual({ kind: 'unavailable', code: 'network' });
    const never = ((_u: string, i: RequestInit) => new Promise((_, no) => i.signal?.addEventListener('abort', () => no(i.signal?.reason)))) as never;
    expect(await askVies({ country: 'DE', rest: '1' }, null, never, 20)).toEqual({ kind: 'unavailable', code: 'timeout' });
  });

  it('with our own number there is a consultation number; when that number is refused it asks without it', async () => {
    const seen: string[] = [];
    const call2 = (async (_u: string, i: RequestInit) => {
      seen.push(String(i.body));
      return new Response(JSON.stringify(seen.length === 1 ? failure('INVALID_REQUESTER_INFO') : { ...VALID, requestIdentifier: 'WAPIAAAA' }));
    }) as never;
    expect(await askVies({ country: 'DE', rest: '123456789' }, { country: 'EL', rest: '999999999' }, call2)).toMatchObject({ kind: 'valid', consultation_number: 'WAPIAAAA' });
    expect([seen.length, seen[0].includes('requesterNumber'), seen[1].includes('requesterNumber')]).toEqual([2, true, false]);
  });
});

describe('while the customer accepts', () => {
  it('flag off: nobody is asked and nothing is stored', async () => {
    expect(await check(NUMBER)).toBe('skip');
    await created();
    await drain(w);
    expect(await sweepVat(w.env, w.ports, w.clock.now())).toBe(0);
    expect([asked, rows('vat_checks'), rows('order_vat_checks')]).toEqual([[], [], []]);
  });

  it('valid, wrong, not in the register, no answer: only a word, never name or address, and one question a day', async () => {
    flag('vat_check');
    const r = await post({ action: 'check_vat', rfq_id: QUOTE, vat_id: 'de 123 456 789', country: 'Germany' });
    expect(await r.json()).toEqual({ state: 'ok' });
    expect(await check()).toBe('ok'); // the number we know, answered from the store
    expect(asked).toEqual([{ countryCode: 'DE', vatNumber: '123456789' }]);
    expect(await check('DE12', 'Germany')).toBe('check');
    expect(await check('GB123456789', 'United Kingdom')).toBe('skip');
    expect(asked).toHaveLength(1);
    register = { ...INVALID, vatNumber: '999999999' };
    expect(await check('DE999999999')).toBe('check');
    register = failure('MS_UNAVAILABLE');
    expect(await check('DE888888888')).toBe('skip');
    register = () => { throw new TypeError('down'); };
    expect(await check('DE888888888')).toBe('skip');
    expect(rows('vat_checks').map((x) => [x.number, x.result])).toEqual([[NUMBER, 'valid'], ['DE999999999', 'invalid']]);
  });

  it('only for a request of his own; partners and strangers get nothing', async () => {
    flag('vat_check');
    expect((await call(w, 'POST', FN, { action: 'check_vat', rfq_id: QUOTE })).status).toBe(401);
    for (const who of ['partner', 'other'] as const) {
      expect((await post({ action: 'check_vat', rfq_id: QUOTE }, who)).status).toBe(404);
      expect((await call(w, 'GET', `${FN}?rfq=${QUOTE}`, undefined, who)).status).toBe(404);
      expect((await call(w, 'GET', `${FN}?order=${ORDER}`, undefined, who)).status).toBe(404);
    }
    expect((await call(w, 'GET', `${FN}?order=${ORDER}`, undefined, 'customer')).status).toBe(404);
    for (const body of [{ action: 'allow', rfq_id: QUOTE, allowed: true }, { action: 'recheck', order_id: ORDER }, { action: 'reviewed', order_id: ORDER }]) expect((await post(body)).status).toBe(403);
    expect(asked).toEqual([]);
  });

  it('too many checks: "skip", not an error', async () => {
    flag('vat_check');
    (w.env as { DATA_RATE_LIMIT_PUBLIC?: unknown }).DATA_RATE_LIMIT_PUBLIC = { limit: async () => ({ success: false }) };
    expect(await check(NUMBER)).toBe('skip');
    expect(asked).toEqual([]);
  });
});

describe('the result on the order', () => {
  const read = async () => (await (await call(w, 'GET', `${FN}?order=${ORDER}`, undefined, 'staff')).json()) as { vat: Record<string, unknown> | null };
  const notices = () => w.ports.telegram.texts.map((x) => JSON.stringify(x)).filter((x) => x.includes('VAT number'));

  it('takes the answer of the acceptance; a repeated message changes nothing; staff see name and address', async () => {
    flag('vat_check');
    const before = [rows('orders'), rows('rfqs'), rows('customers')];
    await check();
    await created();
    await created();
    await drain(w);
    expect(asked).toHaveLength(1);
    expect(rows('order_vat_checks')).toHaveLength(1);
    expect((await read()).vat).toMatchObject({ state: 'valid', given: NUMBER, number: NUMBER, country: 'DE', register: { name: 'REGISTERED GMBH' } });
    expect(notices()).toEqual([]);
    expect(await flaggedOrders(w.db)).toEqual([]);
    // No price, VAT rate or status follows from it.
    expect([rows('orders'), rows('rfqs'), rows('customers')]).toEqual(before);
  });

  it('the register is down: the order waits for it, is asked again later, and after four days staff are told', async () => {
    flag('vat_check');
    register = failure('MS_UNAVAILABLE');
    await created();
    await drain(w);
    expect(asked).toEqual([]); // the consumer asks nobody
    for (const pause of RETRY_MINUTES) {
      await sweepVat(w.env, w.ports, w.clock.now());
      expect((await read()).vat).toMatchObject({ state: 'pending' });
      await sweepVat(w.env, w.ports, w.clock.now()); // too early
      w.clock.advance(pause * 60_000 + 1000);
    }
    expect([asked.length, notices().length]).toEqual([RETRY_MINUTES.length, 0]);
    await sweepVat(w.env, w.ports, w.clock.now());
    expect((await read()).vat).toMatchObject({ state: 'unanswered' });
    expect(notices()).toHaveLength(1);
    expect(await flaggedOrders(w.db)).toEqual([{ order_id: ORDER }]);
    // Staff ask again when it is back.
    register = VALID;
    expect(((await (await post({ action: 'recheck', order_id: ORDER }, 'staff')).json()) as { vat: unknown }).vat).toMatchObject({ state: 'valid' });
    expect(await flaggedOrders(w.db)).toEqual([]);
  });

  it('one question without an answer: marked for staff at once, without a message; "valid" clears it, "not valid" marks it anew', async () => {
    flag('vat_check');
    for (const [later, flagged] of [[VALID, 0], [INVALID, 1]] as const) {
      w.sqlite.exec('DELETE FROM order_vat_checks; DELETE FROM vat_checks');
      register = failure('MS_UNAVAILABLE');
      await created();
      await drain(w);
      expect(await flaggedOrders(w.db)).toEqual([]); // nobody has been asked yet
      await sweepVat(w.env, w.ports, w.clock.now());
      expect((await read()).vat).toMatchObject({ state: 'pending', attempts: 1 });
      expect([await flaggedOrders(w.db), notices()]).toEqual([[{ order_id: ORDER }], []]);
      await post({ action: 'reviewed', order_id: ORDER }, 'staff');
      expect(await flaggedOrders(w.db)).toEqual([]);
      register = later;
      w.clock.advance(11 * 60_000);
      await sweepVat(w.env, w.ports, w.clock.now());
      expect(await flaggedOrders(w.db)).toHaveLength(flagged);
      expect(notices()).toHaveLength(flagged);
    }
  });

  it('"Check again" while the register is silent keeps the answer, its date, its consultation number and the review', async () => {
    flag('vat_check');
    register = { ...VALID, requestIdentifier: 'WAPIAAAA1' };
    await check();
    await created();
    await drain(w);
    await post({ action: 'reviewed', order_id: ORDER }, 'staff');
    const before = rows('order_vat_checks');
    expect(before).toMatchObject([{ state: 'valid', consultation_number: 'WAPIAAAA1' }]);
    const recheck = async () => (await (await post({ action: 'recheck', order_id: ORDER }, 'staff')).json()) as { no_answer?: boolean; vat: unknown };
    register = failure('MS_UNAVAILABLE');
    for (const stored of ['good', 'expired']) {
      if (stored === 'expired') w.sqlite.exec(`UPDATE vat_checks SET expires_at = '2020-01-01T00:00:00Z'`);
      expect(await recheck(), stored).toMatchObject({ no_answer: true, vat: { state: 'valid', consultation_number: 'WAPIAAAA1' } });
      expect(rows('order_vat_checks'), stored).toEqual(before);
    }
    // A real answer replaces it; so does another number, which starts again.
    register = INVALID;
    const answered = await recheck();
    expect(answered).toMatchObject({ vat: { state: 'invalid', reviewed_at: null } });
    expect(answered.no_answer).toBeUndefined();
    register = failure('MS_UNAVAILABLE');
    w.sqlite.exec(`UPDATE customers SET vat_tax_id = 'DE999999999'`);
    expect(await recheck()).toMatchObject({ no_answer: true, vat: { state: 'pending', number: 'DE999999999', checked_at: null } });
    expect(await flaggedOrders(w.db)).toEqual([{ order_id: ORDER }]);
  });

  it('it comes back in between: answered by the next tick', async () => {
    flag('vat_check');
    register = failure('TIMEOUT');
    await created();
    await drain(w);
    await sweepVat(w.env, w.ports, w.clock.now());
    register = INVALID;
    w.clock.advance(11 * 60_000);
    expect(await sweepVat(w.env, w.ports, w.clock.now())).toBe(1);
    expect((await read()).vat).toMatchObject({ state: 'invalid', register: null });
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).not.toMatch(/Example GmbH|123456789/);
    expect(((await (await post({ action: 'reviewed', order_id: ORDER }, 'staff')).json()) as { vat: { reviewed_at: unknown } }).vat.reviewed_at).not.toBeNull();
    expect(await flaggedOrders(w.db)).toEqual([]);
  });

  it('a number outside the EU is accepted without a question and marked; none and a wrong form too', async () => {
    flag('vat_check');
    for (const [vat, country, state, flagged] of [['CHE-123.456.789', 'Switzerland', 'outside', 0], ['', 'Germany', 'missing', 0], ['DE1', 'Germany', 'bad_form', 1]] as const) {
      w.sqlite.exec(`DELETE FROM order_vat_checks; UPDATE customers SET vat_tax_id = '${vat}', country = '${country}'`);
      await created();
      await drain(w);
      expect((await read()).vat).toMatchObject({ state });
      expect(await flaggedOrders(w.db)).toHaveLength(flagged);
    }
    w.sqlite.exec(`UPDATE orders SET status = 'cancelled'`);
    expect(await flaggedOrders(w.db)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('an order whose message got lost is found; one from before the switch is not', async () => {
    flag('vat_check');
    await w.db.insert('business_events', { type: 'order_created', subject_type: 'order', subject_id: ORDER, event_key: 'lost', payload: {}, created_at: new Date(w.clock.now().getTime() - 30 * 60_000).toISOString() });
    w.sqlite.exec(`UPDATE feature_flags SET updated_at = '${new Date().toISOString()}' WHERE key = 'portal.vat_check'`);
    expect(await sweepVat(w.env, w.ports, w.clock.now())).toBe(0);
    flag('vat_check');
    expect(await sweepVat(w.env, w.ports, w.clock.now())).toBe(2); // the row, then its answer
    expect((await read()).vat).toMatchObject({ state: 'valid' });
  });
});

describe('the purchase order', () => {
  const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
  const offer = async () => (await call(w, 'GET', `${FN}?rfq=${QUOTE}`, undefined, 'customer')).json();
  const allow = (allowed: unknown) => post({ action: 'allow', rfq_id: QUOTE, allowed }, 'staff');
  const upload = (bytes: Uint8Array, name = 'po 4500.pdf', who: Who = 'customer') => call(w, 'POST', `${FN}/file?rfq=${QUOTE}&name=${encodeURIComponent(name)}`, bytes, who, { 'content-length': String(bytes.length) });
  const accept = (p_terms: Record<string, unknown>) => call(w, 'POST', '/rest/v1/rpc/quote_accept', { p_rfq_id: QUOTE, p_terms }, 'customer');

  it('is offered only when the flag is on, a term is entered and staff have allowed this customer', async () => {
    expect(await offer()).toEqual({ po: null });
    flag('po_terms', true, { payment_days: 30 });
    expect(await offer()).toEqual({ po: null });
    expect(await (await allow(true)).json()).toMatchObject({ customer: { id: CUSTOMER, allowed: true, orders: 1 } });
    expect(await offer()).toEqual({ po: { payment_days: 30 } });
    expect((await allow('yes')).status).toBe(400);
    await allow(false);
    expect(await offer()).toEqual({ po: null });
    expect((await upload(PDF)).status).toBe(409);
    expect(w.sqlite.rows('SELECT changed_by FROM customer_po_terms')).toEqual([{ changed_by: UID.staff }]);
  });

  it('a customer without an order that stands cannot be allowed, and an old permission is worth nothing to him', async () => {
    flag('po_terms', true, { payment_days: 30 });
    await allow(true);
    w.sqlite.exec(`UPDATE orders SET status = 'cancelled'`);
    expect(await offer()).toEqual({ po: null });
    expect((await accept({ po_number: '4500', payment_days: 30 })).ok).toBe(false);
    expect((await allow(false)).status).toBe(200);
    const r = await allow(true);
    expect([r.status, await r.json()]).toEqual([409, { error: 'no_order_yet' }]);
    expect(w.sqlite.rows('SELECT allowed FROM customer_po_terms')).toEqual([{ allowed: 0 }]);
  });

  it('a PDF or picture by its content, five at most, readable by staff and this customer only', async () => {
    flag('po_terms', true, { payment_days: 30 });
    await allow(true);
    const pdf = (await (await upload(PDF, '..\\x/<b>po 4500</b>.exe')).json()) as { id: string; name: string };
    expect(pdf.name).toBe('b.pdf');
    const photo = (await (await upload(sample('jpeg'), 'scan.pdf')).json()) as { id: string; name: string };
    expect(photo.name).toBe('scan.jpg');
    expect((await upload(new TextEncoder().encode('<html><script>1</script>'), 'po.pdf')).status).toBe(415);
    expect((await upload(PDF, 'x.pdf', 'other')).status).toBe(404);
    expect((await upload(PDF, 'x.pdf', 'staff')).status).toBe(403);
    expect((await call(w, 'POST', `${FN}/file?rfq=${QUOTE}`, PDF, 'customer', { 'content-length': String(11 * 1024 * 1024) })).status).toBe(413);
    for (const who of ['staff', 'customer'] as const) {
      const r = await call(w, 'GET', `${FN}/file?file=${pdf.id}`, undefined, who);
      expect([r.status, r.headers.get('content-type'), r.headers.get('x-content-type-options'), r.headers.get('content-disposition')?.startsWith('attachment;')]).toEqual([200, 'application/pdf', 'nosniff', true]);
    }
    expect(new TextDecoder('latin1').decode(await (await call(w, 'GET', `${FN}/file?file=${photo.id}`, undefined, 'staff')).arrayBuffer())).not.toMatch(/HIDDEN/);
    for (const who of ['partner', 'other'] as const) expect((await call(w, 'GET', `${FN}/file?file=${pdf.id}`, undefined, who)).status).toBe(404);
    expect((await call(w, 'GET', `${FN}/file?file=${pdf.id}`)).status).toBe(401);
    for (let i = 0; i < 3; i++) expect((await upload(PDF)).status).toBe(200);
    expect((await upload(PDF)).status).toBe(409);
  });

  it('from the acceptance to the order page and the mail; the unused file goes after a week, the used one stays', async () => {
    flag('po_terms', true, { payment_days: 30 });
    await allow(true);
    const { id: used } = (await (await upload(PDF)).json()) as { id: string };
    await upload(PDF);
    const r = await accept({ po_number: '4500/A-7', payment_days: 30, file_id: used });
    const [order] = (await r.json()) as Array<{ order_id: string }>;
    expect(r.status).toBe(200);
    flag('po_terms', false);
    expect(await (await call(w, 'GET', `${FN}?order=${order.order_id}`, undefined, 'staff')).json()).toMatchObject({ po_terms: false, terms: { po_number: '4500/A-7', payment_days: 30, file: { id: used, name: 'po 4500.pdf' } } });
    expect(await (await call(w, 'GET', `${FN}?rfq=${QUOTE}`, undefined, 'staff')).json()).toMatchObject({ order_id: order.order_id, terms: { po_number: '4500/A-7' } });
    const facts = await orderFacts(w.db, order.order_id);
    const { body } = orderMailText('order_confirmed', { ...facts!, language: 'en' }, { site_origin: 'https://www.micronshub.eu' });
    expect(body).toContain('Your purchase order: 4500/A-7\nPayment: by invoice, within 30 days');
    expect(mailHtml(orderMailText('order_confirmed', { ...facts!, language: 'de', purchase: { po_number: '<b>1</b> https://evil.test', payment_days: 30 } }, { site_origin: 'https://www.micronshub.eu' }).body, { site_origin: 'https://www.micronshub.eu' })).toMatch(/&lt;b&gt;1&lt;\/b&gt; https evil\.test/);
    expect(orderMailText('order_confirmed', { ...(await orderFacts(w.db, ORDER))!, language: 'en' }, { site_origin: 'https://www.micronshub.eu' }).body).not.toContain('purchase order');
    // The partner of an order reads the order row; the purchase order is not on it.
    expect(withoutIds(JSON.stringify(w.sqlite.rows(`SELECT * FROM orders WHERE id = '${order.order_id}'`)))).not.toContain('4500');
    const later = new Date(Date.now() + 8 * DAY);
    expect(await cleanPurchases(w.db, w.env.PRIVATE_FILES as never, later)).toBe(1);
    expect(rows('po_files').map((f) => f.id)).toEqual([used]);
    expect((await call(w, 'GET', `${FN}/file?file=${used}`, undefined, 'staff')).status).toBe(200);
  });

  it('works next to the mails about orders', async () => {
    mailsOn(w);
    flag('vat_check');
    await created();
    await drain(w);
    expect([rows('order_mails').length, rows('order_vat_checks').length]).toEqual([1, 1]);
  });
});
