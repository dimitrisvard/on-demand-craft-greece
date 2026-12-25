// /functions/v1/purchase-terms (roadmap WP 8.2): the VAT number and the purchase order around the acceptance of a quote.
// Flags portal.vat_check and portal.po_terms. The acceptance itself is quote_accept (shared/src/data/rpc/quote-accept.ts),
// which decides the terms again; nothing here writes an order.
//
//   GET  ?rfq=<id>           customer of the request: PurchaseOffer; staff: StaffPurchase (shared/src/business/purchase-terms.ts)
//   GET  ?order=<id>         staff: StaffPurchase
//   GET  /file?file=<id>     the purchase order file, as a download: staff and the customer of the request
//   POST { action: 'check_vat', rfq_id, vat_id?, country? }   customer or staff: { state: 'ok' | 'check' | 'skip' }
//   POST /file?rfq=<id>&name=<file name>&size=<bytes>   the customer of the request; body = the file. { id, name }
//   POST { action: 'allow', rfq_id, allowed }                 staff: may this customer pay against a purchase order;
//                                                             409 for one without an order that is not cancelled
//   POST { action: 'recheck' | 'reviewed', order_id }         staff; no_answer: true when the register did not answer
//
// Rules
//   - Somebody else's request, order or file answers 404, like one that does not exist. Partners are "somebody else".
//   - check_vat never says more than "please look at it again": name and address of the register are for staff only. More
//     than a few checks a minute, a switched-off flag and every failure answer 'skip', so nobody is held up.
//   - A file goes through the check of WP 2.6 (kind from the bytes, hidden data of a photo removed): PDF or picture, at most
//     10 MB, five for one request. It is stored under po/, which no other route reads, and always leaves as a download.
//   - What was agreed with an order stays visible to staff when the flags are off.
//   - Log lines: action, outcome and ids.

import { poFileName, PO_FILE_MAX_BYTES, PO_FILES_PER_REQUEST, type PurchaseOffer, type StaffPurchase } from '../../../../shared/src/business/purchase-terms';
import { offeredDays } from '../../../../shared/src/data/rpc/purchase-terms';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { sha256Hex } from '../../../../shared/src/sha256';
import { PICTURE_KINDS, storeChecked } from '../../../../shared/src/storage/checked-upload';
import { readBody, takeMemory } from '../../../../shared/src/storage/picture-memory';
import { readFlag } from '../../agents/flags';
import type { Db, Row } from '../../db/postgrest';
import { LOG_PREFIX } from '../../env';
import { checkAgain, checkForCustomer, knownVat, registerRow, VAT_FLAG, type OrderVatRow } from '../../vat/index';
import { callDb, readJsonObject, UUID_PATTERN } from './auth-gate';
import type { FnContext } from './registry';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const answer = (status: number, body: unknown): Response => jsonResponse(status, body, NO_STORE);
const refuse = (status: number, error: string): Response => answer(status, { error });
const EXTENSION: Readonly<Record<string, string>> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' };

interface Rfq extends Row { id: string; customer_id: string | null; status: string | null }
interface PoFile extends Row { id: string; rfq_id: string; object_name: string; file_name: string; content_type: string }

const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID_PATTERN.test(v) ? v.toLowerCase() : null);
const one = async <T extends Row>(db: Db, table: string, column: string, value: string, columns?: string): Promise<T | null> =>
  (await db.select<T>(table, { ...(columns ? { columns } : {}), filters: [[column, 'eq', value]], limit: 1 }))[0] ?? null;

const isStaff = (fc: FnContext): boolean => fc.auth?.staff === true;
const owns = (fc: FnContext, rfq: Rfq): boolean => rfq.customer_id !== null && fc.auth?.customerIds.includes(rfq.customer_id) === true;

async function loadRfq(db: Db, fc: FnContext, id: unknown): Promise<Rfq | null> {
  const key = uuid(id);
  const rfq = key ? await one<Rfq>(db, 'rfqs', 'id', key, 'id,customer_id,status') : null;
  return rfq && (isStaff(fc) || owns(fc, rfq)) ? rfq : null;
}

async function staffState(db: Db, fc: FnContext, at: { order: string | null; customer: string | null }): Promise<StaffPurchase> {
  const vat = at.order ? await one<OrderVatRow>(db, 'order_vat_checks', 'order_id', at.order) : null;
  const terms = at.order ? await one<Row & { po_number: string; payment_days: number; file_id: string | null; accepted_at: string }>(db, 'order_po_terms', 'order_id', at.order) : null;
  const file = terms?.file_id ? await one<PoFile>(db, 'po_files', 'id', terms.file_id, 'id,file_name') : null;
  const register = vat?.number ? await registerRow(db, vat.number) : null;
  const allowed = at.customer ? await one<Row & { allowed: boolean; changed_at: string }>(db, 'customer_po_terms', 'customer_id', at.customer) : null;
  const orders = at.customer ? await db.select<{ status: string | null }>('orders', { columns: 'status', filters: [['customer_id', 'eq', at.customer]], limit: 200 }) : [];
  return {
    vat_check: (await readFlag(fc.env, VAT_FLAG)).enabled,
    po_terms: (await readFlag(fc.env, 'portal.po_terms')).enabled,
    order_id: at.order,
    vat: vat
      ? {
          state: vat.state, given: vat.given, number: vat.number, country: vat.country, checked_at: vat.checked_at, consultation_number: vat.consultation_number, attempts: vat.attempts, reviewed_at: vat.reviewed_at,
          register: register && (register.name || register.address) ? { name: register.name, address: register.address } : null,
        }
      : null,
    terms: terms ? { po_number: terms.po_number, payment_days: terms.payment_days, accepted_at: terms.accepted_at, file: file ? { id: file.id, name: file.file_name } : null } : null,
    customer: at.customer
      ? { id: at.customer, allowed: allowed?.allowed === true, changed_at: allowed?.changed_at ?? null, orders: orders.filter((o) => o.status !== 'cancelled').length }
      : null,
  };
}

/** The order the acceptance of this request wrote: the first one. */
async function stateOfRfq(db: Db, fc: FnContext, rfq: Rfq): Promise<StaffPurchase> {
  const [order] = await db.select<{ id: string }>('orders', { columns: 'id', filters: [['rfq_id', 'eq', rfq.id]], order: [{ column: 'created_at', ascending: true }], limit: 1 });
  return staffState(db, fc, { order: order?.id ?? null, customer: rfq.customer_id });
}

async function stateOfOrder(db: Db, fc: FnContext, id: string): Promise<StaffPurchase | null> {
  const order = await one<Row & { id: string; customer_id: string | null }>(db, 'orders', 'id', id, 'id,customer_id');
  return order ? staffState(db, fc, { order: order.id, customer: order.customer_id }) : null;
}

async function sendFile(db: Db, fc: FnContext, id: unknown): Promise<Response> {
  const key = uuid(id);
  const file = key ? await one<PoFile>(db, 'po_files', 'id', key) : null;
  if (!file || !(await loadRfq(db, fc, file.rfq_id))) return refuse(404, 'not_found');
  const object = fc.env.PRIVATE_FILES ? await fc.env.PRIVATE_FILES.get(file.object_name) : null;
  if (!object) return refuse(404, 'not_found');
  const type = Object.hasOwn(EXTENSION, file.content_type) ? file.content_type : 'application/octet-stream';
  return new Response(object.body, {
    headers: {
      ...NO_STORE, 'Content-Type': type, 'Content-Disposition': `attachment; filename="purchase-order-${file.id.slice(0, 8)}.${EXTENSION[type] ?? 'bin'}"`,
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Referrer-Policy': 'no-referrer',
    },
  });
}

async function takeFile(request: Request, db: Db, fc: FnContext, rfq: Rfq, query: URLSearchParams): Promise<Response> {
  const bucket = fc.env.PRIVATE_FILES;
  const stop = async (status: number, error: string): Promise<Response> => {
    await request.body?.cancel().catch(() => {});
    return refuse(status, error);
  };
  if (!owns(fc, rfq)) return stop(403, 'forbidden');
  if (rfq.status !== 'sent' || (await offeredDays({ driver: fc.driver }, rfq.customer_id)) === null) return stop(409, 'not_available');
  if (!bucket) return stop(503, 'storage_missing');
  // The body must have exactly this many bytes (readBody). The query says it when a hop has dropped the header.
  const size = Number(request.headers.get('content-length') ?? query.get('size') ?? NaN);
  if (!request.body || !Number.isInteger(size) || size < 1) return stop(411, 'length_required');
  if (size > PO_FILE_MAX_BYTES) return stop(413, 'too_large');
  if ((await db.select('po_files', { columns: 'id', filters: [['rfq_id', 'eq', rfq.id]], limit: PO_FILES_PER_REQUEST })).length >= PO_FILES_PER_REQUEST) return stop(409, 'too_many');
  const release = await takeMemory(size);
  if (!release) return stop(503, 'busy');
  try {
    const bytes = await readBody(request.body, size);
    if (!bytes) return refuse(400, 'incomplete');
    const sha256 = await sha256Hex(bytes);
    const id = fc.uuid();
    const objectName = `po/${rfq.id}/${id}`;
    const stored = await storeChecked(bucket, { key: objectName, bytes, accept: ['pdf', ...PICTURE_KINDS] });
    if (!stored.ok) return refuse(stored.status, stored.error);
    const row = { id, rfq_id: rfq.id, uploaded_by: fc.principal.kind === 'user' ? fc.principal.uid : null, object_name: objectName, file_name: poFileName(query.get('name'), EXTENSION[stored.type]), content_type: stored.type, size: stored.size, sha256, created_at: fc.now().toISOString() };
    try {
      await db.insert('po_files', row);
    } catch (error) {
      await bucket.delete(objectName); // no row: nobody would ever delete it
      throw error;
    }
    return answer(200, { id, name: row.file_name });
  } finally {
    release();
  }
}

async function checkVat(db: Db, fc: FnContext, body: Record<string, unknown>): Promise<Response> {
  const rfq = await loadRfq(db, fc, body.rfq_id);
  if (!rfq) return refuse(404, 'not_found');
  if (!(await readFlag(fc.env, VAT_FLAG)).enabled) return answer(200, { state: 'skip' });
  const uid = fc.principal.kind === 'user' ? fc.principal.uid : '-';
  const free = await fc.env.DATA_RATE_LIMIT_PUBLIC?.limit({ key: `vat:${uid}` }).catch(() => ({ success: true }));
  if (free && !free.success) return answer(200, { state: 'skip' });
  const known = typeof body.vat_id === 'string' ? { given: body.vat_id.slice(0, 200), country: body.country } : await knownVat(db, rfq.customer_id, rfq.id);
  return answer(200, { state: await checkForCustomer(fc.env, db, known.given, known.country, fc.now()) });
}

async function staffAction(db: Db, fc: FnContext, body: Record<string, unknown>): Promise<Response> {
  if (!isStaff(fc)) return refuse(403, 'forbidden');
  const by = fc.principal.kind === 'user' ? fc.principal.uid : null;
  const at = fc.now().toISOString();
  if (body.action === 'allow') {
    const rfq = await loadRfq(db, fc, body.rfq_id);
    if (!rfq) return refuse(404, 'not_found');
    if (typeof body.allowed !== 'boolean') return refuse(400, 'bad_value');
    if (!rfq.customer_id) return refuse(409, 'no_customer');
    if (body.allowed && (await stateOfRfq(db, fc, rfq)).customer?.orders === 0) return refuse(409, 'no_order_yet');
    await db.insert('customer_po_terms', { customer_id: rfq.customer_id, allowed: body.allowed, changed_by: by, changed_at: at }, { onConflict: ['customer_id'], ignoreDuplicates: false });
    return answer(200, await stateOfRfq(db, fc, rfq));
  }
  const id = uuid(body.order_id);
  if (!id) return refuse(404, 'not_found');
  let silent = false;
  if (body.action === 'recheck') {
    if (!(await readFlag(fc.env, VAT_FLAG)).enabled) return refuse(409, 'switched_off');
    const outcome = await checkAgain(fc.env, db, id, fc.now());
    if (outcome === 'not_found') return refuse(404, 'not_found');
    silent = outcome === 'no_answer';
  } else if (body.action === 'reviewed') {
    await db.update('order_vat_checks', { reviewed_at: at, reviewed_by: by }, { filters: [['order_id', 'eq', id]] });
  } else return refuse(400, 'bad_action');
  const state = await stateOfOrder(db, fc, id);
  return state ? answer(200, silent ? { ...state, no_answer: true } : state) : refuse(404, 'not_found');
}

export async function purchaseTerms(request: Request, rest: string, fc: FnContext): Promise<Response> {
  if (fc.principal.kind !== 'user' || !fc.auth) return refuse(401, 'unauthorized');
  if (rest !== '' && rest !== '/file') return refuse(404, 'not_found');
  if (request.method !== 'GET' && request.method !== 'POST') return refuse(405, 'method_not_allowed');
  const db = callDb(fc);
  const query = new URL(request.url).searchParams;

  if (request.method === 'GET') {
    if (rest === '/file') return sendFile(db, fc, query.get('file'));
    if (query.has('order')) {
      const id = uuid(query.get('order'));
      const state = id && isStaff(fc) ? await stateOfOrder(db, fc, id) : null;
      return state ? answer(200, state) : refuse(404, 'not_found');
    }
    const rfq = await loadRfq(db, fc, query.get('rfq'));
    if (!rfq) return refuse(404, 'not_found');
    if (isStaff(fc)) return answer(200, await stateOfRfq(db, fc, rfq));
    const days = await offeredDays({ driver: fc.driver }, rfq.customer_id);
    return answer(200, { po: days === null ? null : { payment_days: days } } satisfies PurchaseOffer);
  }

  let response: Response;
  let action = 'file';
  if (rest === '/file') {
    const rfq = await loadRfq(db, fc, query.get('rfq'));
    if (!rfq) {
      await request.body?.cancel().catch(() => {});
      return refuse(404, 'not_found');
    }
    response = await takeFile(request, db, fc, rfq, query);
  } else {
    const read = await readJsonObject(request, 8 * 1024);
    if (!read.ok) return refuse(read.reason === 'too_large' ? 413 : 400, read.reason);
    action = ['check_vat', 'allow', 'recheck', 'reviewed'].includes(String(read.value.action)) ? String(read.value.action) : 'unknown';
    response = action === 'check_vat' ? await checkVat(db, fc, read.value) : await staffAction(db, fc, read.value);
  }
  console.log(formatLogLine(LOG_PREFIX, 'fn purchase terms', { action, status: response.status }));
  return response;
}
