// /functions/v1/customer-area (roadmap WP 8.1): what a signed-in customer sees of his orders and parts, and "Reorder".
// Flag portal.customer_area; while it is off every call answers 404, like an unknown name.
//
//   GET  /orders                     {orders: AreaOrder[]}
//   GET  /order?id=<id>              AreaOrderDetail (shared/src/business/customer-area.ts)
//   GET  /photo?order=<id>&photo=<id>   the picture
//   GET  /parts                      PartsAnswer
//   POST /reorder {order_id, language}  ReorderAnswer: a new quote request made from the order
//
// Rules
//   - Own rows only: everything starts from rows read as the customer, under the row policies (customer-area/parts.ts).
//     Somebody else's order answers like one that does not exist, and so does a photo that is not released.
//   - Named fields only. Never in an answer: a partner, a cost, a note, a mail that waits or failed, an unsent quote, a
//     file hash, a photo staff did not release, a result of the VAT check (roadmap WP 8.2).
//   - The customer's own purchase order (number, term, file) stands on the page of the order accepted with it, also while
//     portal.po_terms is off. Its file comes from /functions/v1/purchase-terms/file, which checks the owner again.
//   - "Reorder" makes one quote request per order at a time (rpc create_reorder_rfq), never an order, and says no price.
//     Staff are told and files are copied after the answer, in that order; the dispatcher does what is left over.
//   - A file is downloaded through /api/s3 with its path, which checks the owner again and gives a link that expires.
//   - Log lines: action, outcome and ids.

import { CUSTOMER_AREA_FLAG, orderedQuantity, orderTimeline, reachedSteps, realItems, realParts, type AreaOrder, type AreaOrderDetail, type LibraryItem, type PartsAnswer, type ReorderAnswer, type SentMail, type StatusEvent } from '../../../../shared/src/business/customer-area';
import { describeError } from '../../../../shared/src/compat/vercel-node';
import { REORDER_OPEN_MS } from '../../../../shared/src/data/rpc/customer-area';
import type { AuthContext } from '../../../../shared/src/data/types';
import { formatLogLine } from '../../../../shared/src/http/log';
import { jsonResponse } from '../../../../shared/src/http/json';
import { customerLanguage } from '../../../../shared/src/mail/customer-messages.js';
import { readFlag } from '../../agents/flags';
import { copyReorderFiles, HASH_FILES, hashFiles } from '../../customer-area/files';
import { announceReorder } from '../../customer-area/notice';
import { loadParts, ownContext, ownRows } from '../../customer-area/parts';
import { COPIED_COLUMNS, reorderPayload } from '../../customer-area/reorder';
import { DbError, type Db } from '../../db/postgrest';
import { LOG_PREFIX } from '../../env';
import { resendMailer } from '../../mail-out/resend';
import { callDb, readJsonObject, UUID_PATTERN } from './auth-gate';
import type { FnContext } from './registry';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const answer = (status: number, body: unknown): Response => jsonResponse(status, body, NO_STORE);
const refuse = (status: number, error: string): Response => answer(status, { error });
const ORDERS_MAX = 200;

const ORDER_COLUMNS = 'id,rfq_id,po_number,from_rfq_number,status,production_status,shipping_status,carrier,tracking_number,shipped_at,delivered_at,created_at';
interface Order {
  id: string; rfq_id: string | null; po_number: string | null; from_rfq_number: string | null; status: string | null;
  production_status: string | null; shipping_status: string | null; carrier: string | null; tracking_number: string | null;
  shipped_at: string | null; delivered_at: string | null; created_at: string | null;
}
type Item = LibraryItem & { description: string | null };

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const numberOf = (o: Order): string => text(o.po_number) ?? text(o.from_rfq_number) ?? `PO-${o.id.slice(0, 8).toUpperCase()}`;
const summary = (o: Order): AreaOrder => ({ id: o.id, number: numberOf(o), rfq_id: o.rfq_id, rfq_number: text(o.from_rfq_number), cancelled: o.status === 'cancelled', created_at: o.created_at });

async function ownOrder(fc: FnContext, own: AuthContext, id: unknown): Promise<Order | null> {
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) return null;
  return (await ownRows<Order>(fc.engine, own, 'orders', ORDER_COLUMNS, [['id', 'eq', id.toLowerCase()]], 1))[0] ?? null;
}

/** The request of the order when it is the customer's own, with these columns. */
async function ownRequest(fc: FnContext, own: AuthContext, order: Order, columns: string): Promise<Record<string, unknown> | null> {
  return order.rfq_id ? ((await ownRows<Record<string, unknown>>(fc.engine, own, 'rfqs', columns, [['id', 'eq', order.rfq_id]], 1))[0] ?? null) : null;
}
const ownItems = (fc: FnContext, own: AuthContext, order: Order): Promise<Item[]> => ownRows<Item>(fc.engine, own, 'order_items', 'order_id,product_name,description,quantity,unit_price', [['order_id', 'eq', order.id]], 200);

/** The name a customer knows a part by: its first file, else its name in the request. */
function partLine(part: Record<string, unknown>, quantity: number | null): AreaOrderDetail['parts'][number] {
  const ov = (typeof part.original_values === 'object' && part.original_values !== null ? part.original_values : {}) as Record<string, unknown>;
  const file = Array.isArray(ov.files) ? text(ov.files[0]) : null;
  const material = [text(ov.materialLabel) ?? text(ov.material), text(ov.materialSubtypeLabel)].filter(Boolean).join(' ');
  return { name: file ?? text(part.product_name) ?? '', detail: [text(ov.processLabel) ?? text(ov.process), material].filter(Boolean).join(', ') || null, quantity };
}

async function openReorder(fc: FnContext, db: Db, own: AuthContext, order: Order): Promise<AreaOrderDetail['open_reorder']> {
  const rows = await db.select<{ rfq_id: string | null }>('reorders', { columns: 'rfq_id', filters: [['order_id', 'eq', order.id], ['user_id', 'eq', String(own.uid)], ['created_at', 'gte', new Date(fc.now().getTime() - REORDER_OPEN_MS).toISOString()]], order: [{ column: 'created_at', ascending: false }], limit: 10 });
  // Without the ones whose request was deleted.
  const ids = rows.flatMap((r) => r.rfq_id ?? []);
  if (ids.length === 0) return null;
  const [rfq] = await ownRows<{ id: string; rfq_number: string | null }>(fc.engine, own, 'rfqs', 'id,rfq_number', [['id', 'in', ids], ['status', 'eq', 'draft']], 1);
  return rfq ? { rfq_id: rfq.id, rfq_number: rfq.rfq_number } : null;
}

async function purchaseOf(db: Db, order: Order): Promise<AreaOrderDetail['purchase']> {
  const [terms] = await db.select<{ po_number: string; payment_days: number; file_id: string | null }>('order_po_terms', { columns: 'po_number,payment_days,file_id', filters: [['order_id', 'eq', order.id]], limit: 1 });
  if (!terms) return null;
  const [file] = terms.file_id ? await db.select<{ id: string; file_name: string }>('po_files', { columns: 'id,file_name', filters: [['id', 'eq', terms.file_id]], limit: 1 }) : [];
  return { po_number: terms.po_number, payment_days: Number(terms.payment_days), file: file ? { id: file.id, name: file.file_name } : null };
}

async function detail(fc: FnContext, own: AuthContext, order: Order): Promise<AreaOrderDetail> {
  const db = callDb(fc);
  const [events, mails, photos, rfq, allItems, open, purchase] = await Promise.all([
    db.select<StatusEvent & Record<string, unknown>>('business_events', { columns: 'payload,created_at', filters: [['subject_type', 'eq', 'order'], ['subject_id', 'eq', order.id], ['type', 'eq', 'order_status_changed']], order: [{ column: 'created_at', ascending: false }], limit: 100 }),
    db.select<SentMail & Record<string, unknown>>('order_mails', { columns: 'kind,sent_at', filters: [['order_id', 'eq', order.id], ['status', 'eq', 'sent']], limit: 20 }),
    db.select<{ id: string; created_at: string }>('order_photos', { columns: 'id,created_at', filters: [['order_id', 'eq', order.id], ...RELEASED], order: [{ column: 'created_at', ascending: true }], limit: 20 }),
    ownRequest(fc, own, order, 'id,parts_details'),
    ownItems(fc, own, order),
    openReorder(fc, db, own, order),
    purchaseOf(db, order),
  ]);
  const items = realItems(allItems);
  const shipped = reachedSteps(order) >= 3;
  const parts = rfq ? realParts(rfq.parts_details) : [];
  return {
    ...summary(order),
    timeline: orderTimeline(order, events, mails),
    carrier: shipped ? text(order.carrier) : null,
    tracking_number: shipped ? text(order.tracking_number) : null,
    photos: photos.map((p) => ({ id: p.id, created_at: p.created_at })),
    parts: parts.length > 0
      ? parts.map((p) => partLine(p, orderedQuantity(p, parts, items) ?? (Number(p.quantity) || null)))
      : items.map((i) => ({ name: text(i.product_name) ?? '', detail: null, quantity: i.quantity })),
    purchase,
    can_reorder: order.status !== 'cancelled' && (parts.length > 0 || items.length > 0),
    open_reorder: open,
  };
}

/** Agreed to by staff and shown to the customer by staff; the first alone is for the mail (roadmap WP 4.4). */
const RELEASED = [['approved_at', 'gte', '1970-01-01T00:00:00Z'], ['customer_released_at', 'gte', '1970-01-01T00:00:00Z']] as const;

async function photo(fc: FnContext, own: AuthContext, query: URLSearchParams): Promise<Response> {
  const order = await ownOrder(fc, own, query.get('order'));
  const id = query.get('photo');
  if (!order || !id || !UUID_PATTERN.test(id)) return refuse(404, 'not_found');
  const [row] = await callDb(fc).select<{ r2_key: string }>('order_photos', { columns: 'r2_key', filters: [['id', 'eq', id.toLowerCase()], ['order_id', 'eq', order.id], ...RELEASED], limit: 1 });
  const file = row ? await fc.env.PRIVATE_FILES?.get(row.r2_key) : null;
  if (!file) return refuse(404, 'not_found');
  return new Response(file.body, { headers: { ...NO_STORE, 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
}

async function parts(fc: FnContext, own: AuthContext): Promise<Response> {
  const library = await loadParts(fc.engine, fc.driver, own);
  if (library.pending > 0) {
    fc.ctx.waitUntil(hashFiles(fc.env, callDb(fc), fc.now(), { limit: HASH_FILES, uid: String(own.uid) }).catch((error: unknown) => {
      console.error(formatLogLine(LOG_PREFIX, 'fn customer area', { action: 'hash' }), describeError(error));
    }));
  }
  return answer(200, { ...library, parts: library.parts.map(({ sha256: _hash, ...p }) => p) } satisfies PartsAnswer);
}

/** After the answer: the messages, then the files, which can take longer than this run lives. One failing does not stop the other. */
async function afterReorder(fc: FnContext, reorderId: string, rfqId: string, language: string, orderNumber: string): Promise<void> {
  const db = callDb(fc);
  const mailer = resendMailer({ apiKey: fc.env.RESEND_API_KEY, baseUrl: fc.env.RESEND_API_BASE });
  const steps: Array<[string, () => Promise<unknown>]> = [
    ['notify', () => announceReorder({ env: fc.env, driver: fc.driver, db, mailer }, { id: reorderId, rfq_id: rfqId, order_number: orderNumber, language }, fc.now())],
    ['copy_files', () => copyReorderFiles(fc.env, db, reorderId, fc.now())],
  ];
  for (const [action, run] of steps) {
    try {
      await run();
    } catch (error) {
      console.error(formatLogLine(LOG_PREFIX, 'fn customer area', { action, rfq_id: rfqId }), describeError(error));
    }
  }
}

async function reorder(request: Request, fc: FnContext, own: AuthContext): Promise<Response> {
  const read = await readJsonObject(request, 1024);
  if (!read.ok) return refuse(read.reason === 'too_large' ? 413 : 400, read.reason);
  const order = await ownOrder(fc, own, read.value.order_id);
  if (!order) return refuse(404, 'not_found');
  if (order.status === 'cancelled') return refuse(409, 'cancelled');
  const db = callDb(fc);
  const [rfq, items] = await Promise.all([ownRequest(fc, own, order, `id,parts_details,${COPIED_COLUMNS.join(',')}`), ownItems(fc, own, order)]);
  const [customer] = await db.select<Record<string, unknown>>('customers', { columns: 'company_name,first_name,last_name,email,phone,vat_tax_id,address,city,zip_code,country', filters: [['user_id', 'eq', String(own.uid)]], order: [{ column: 'created_at', ascending: true }], limit: 1 });
  const id = fc.uuid();
  const language = customerLanguage(read.value.language);
  const payload = await reorderPayload(id, { rfq, items, customer: { ...customer, email: customer?.email ?? own.email }, language }, fc.now());
  if (!payload) return refuse(409, 'nothing_to_reorder');
  let made: ReorderAnswer;
  try {
    made = await db.rpc<ReorderAnswer>('create_reorder_rfq', { p_reorder_id: id, p_order_id: order.id, p_user_id: own.uid, p_order_number: numberOf(order), p_from_rfq_id: rfq ? String(rfq.id) : null, p_payload: payload });
  } catch (error) {
    if (error instanceof DbError && error.status === 429) return refuse(429, 'too_many');
    if (error instanceof DbError && error.status === 404) return refuse(404, 'not_found');
    throw error;
  }
  if (made.created) fc.ctx.waitUntil(afterReorder(fc, id, made.rfq_id, language, numberOf(order)));
  console.log(formatLogLine(LOG_PREFIX, 'fn customer area', { action: 'reorder', order_id: order.id, rfq_id: made.rfq_id, created: made.created ? 1 : 0 }));
  return answer(200, { rfq_id: made.rfq_id, rfq_number: made.rfq_number, created: made.created } satisfies ReorderAnswer);
}

const ROUTES: Readonly<Record<string, string>> = { '/orders': 'GET', '/order': 'GET', '/photo': 'GET', '/parts': 'GET', '/reorder': 'POST' };

export async function customerArea(request: Request, rest: string, fc: FnContext): Promise<Response> {
  if (!(await readFlag(fc.env, CUSTOMER_AREA_FLAG)).enabled) return jsonResponse(404, { code: 'NOT_FOUND', message: 'Requested function was not found' });
  const own = ownContext(fc.auth);
  if (!own) return refuse(401, 'unauthorized');
  if (!Object.hasOwn(ROUTES, rest)) return refuse(404, 'not_found');
  if (ROUTES[rest] !== request.method) return refuse(405, 'bad_method');
  const query = new URL(request.url).searchParams;
  switch (rest) {
    case '/orders':
      return answer(200, { orders: (await ownRows<Order>(fc.engine, own, 'orders', ORDER_COLUMNS, [], ORDERS_MAX)).map(summary) });
    case '/order': {
      const order = await ownOrder(fc, own, query.get('id'));
      return order ? answer(200, await detail(fc, own, order)) : refuse(404, 'not_found');
    }
    case '/photo':
      return photo(fc, own, query);
    case '/parts':
      return parts(fc, own);
    default:
      return reorder(request, fc, own);
  }
}
