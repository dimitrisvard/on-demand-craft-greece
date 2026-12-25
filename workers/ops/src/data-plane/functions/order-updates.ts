// /functions/v1/order-updates (roadmap WP 4.4): what staff and the partner of an order enter about its way to the
// customer. Flag agent.order_updates.
//
//   GET  ?order=<id>                       OrderUpdatesState (shared/src/business/order-mails.ts); {enabled: false}
//                                          while the flag is off, and the pages then show nothing
//   GET  /photo?order=<id>&photo=<id>      the picture
//   POST {order_id, action, ...}           in_production | ready
//                                          shipped | delivered | details   {carrier?, tracking_number?}
//                                          undo | approve_photo | remove_photo {photo_id}   staff only
//                                          release_photo | withdraw_photo {photo_id}   staff only: whether the customer
//                                          sees the photo in the portal (roadmap WP 8.1, flag portal.customer_area)
//                                          no_requests   staff only: the customer wants no mails that ask for something
//   POST /photo?order=<id>                 a JPEG as the body
// Every POST answers the new state, or {error: <code>}.
//
// Rules
//   - Staff: every order. A partner: only an order that is assigned to one of his partner rows (an unassigned order,
//     which he can read on the job board, is not his); an order of somebody else answers like one that does not exist.
//   - The two production steps go forward only. 'undo' takes back the last step: delivered, shipped, ready, in production.
//   - A partner moves the status forward only and sees neither the mails nor the rating.
//   - A photo of a partner goes into a mail only after staff agreed to it. Every photo loses its metadata first
//     (src/orders/photo.ts) and is stored under orders/<order id>/photos/.
//   - The customer area shows a photo only after release_photo. Agreeing to a photo for the mail does not release it.
//   - Log lines: action, outcome and order id.

import { CARRIER_MAX, PHOTO_MAX_BYTES, PHOTOS_PER_ORDER, shippingText, TRACKING_MAX, type OrderMailKind, type OrderMailStatus, type OrderUpdatesState, type ShippingStatus } from '../../../../shared/src/business/order-mails';
import { CUSTOMER_AREA_FLAG } from '../../../../shared/src/business/customer-area';
import { jsonResponse } from '../../../../shared/src/http/json';
import { describeError } from '../../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../../shared/src/http/log';
import { readFlag } from '../../agents/flags';
import type { Db } from '../../db/postgrest';
import { LOG_PREFIX } from '../../env';
import { withdraw, withdrawn } from '../../orders/consent';
import { ORDER_FLAG, orderFacts } from '../../orders/facts';
import { refreshShippedCard } from '../../orders/index';
import { cleanJpeg } from '../../orders/photo';
import { setProduction, setShipping, type ShippingResult } from '../../orders/shipping';
import { makePorts } from '../../ports/index';
import { callDb, readJsonObject, roleGate, UUID_PATTERN } from './auth-gate';
import type { FnContext } from './registry';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const BODIES = { unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } };

const answer = (status: number, body: unknown): Response => jsonResponse(status, body, NO_STORE);
const refuse = (status: number, error: string): Response => answer(status, { error });

interface Order extends Record<string, unknown> {
  id: string;
  partner_id: string | null;
  production_status: string | null;
  shipping_status: ShippingStatus | null;
  carrier: string | null;
  tracking_number: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
}

const REFUSED: Readonly<Partial<Record<ShippingResult, number>>> = { not_found: 404, cancelled: 409, not_forward: 409, conflict: 409 };

async function loadOrder(db: Db, fc: FnContext, id: string | null): Promise<Order | null> {
  if (!id || !UUID_PATTERN.test(id)) return null;
  const [order] = await db.select<Order>('orders', { columns: 'id,partner_id,production_status,shipping_status,carrier,tracking_number,shipped_at,delivered_at', filters: [['id', 'eq', id.toLowerCase()]], limit: 1 });
  if (!order) return null;
  return fc.auth?.staff || (order.partner_id !== null && fc.auth?.partnerIds.includes(order.partner_id)) ? order : null;
}

interface MailRow extends Record<string, unknown> { kind: OrderMailKind; status: OrderMailStatus; error: string | null; draft_id: string | null; sent_at: string | null; created_at: string }

async function mailsOf(db: Db, orderId: string) {
  const rows = await db.select<MailRow>('order_mails', { columns: 'kind,status,error,draft_id,sent_at,created_at', filters: [['order_id', 'eq', orderId]], order: [{ column: 'created_at', ascending: true }], limit: 20 });
  const ids = rows.filter((r) => r.status === 'waiting' && r.draft_id).map((r) => String(r.draft_id));
  const drafts = ids.length > 0 ? await db.select<{ id: string; status: string; agent_run_id: string | null }>('drafts', { columns: 'id,status,agent_run_id', filters: [['id', 'in', ids]], limit: ids.length }) : [];
  return rows.map((r) => {
    const draft = r.status === 'waiting' ? drafts.find((d) => d.id === r.draft_id) : undefined;
    // A card that was rejected or ran out: the mail will not go out any more.
    const over = r.status === 'waiting' && (!draft || draft.status === 'rejected' || draft.status === 'expired');
    return { kind: r.kind, status: over ? ('skipped' as const) : r.status, error: over ? (draft?.status ?? 'deleted') : r.error, run_id: over ? null : (draft?.agent_run_id ?? null), at: r.sent_at ?? r.created_at };
  });
}

async function state(db: Db, fc: FnContext, order: Order): Promise<OrderUpdatesState> {
  const staff = fc.auth?.staff === true;
  const photos = await db.select<{ id: string; created_at: string; approved_at: string | null; customer_released_at: string | null; uploaded_role: string }>('order_photos', {
    columns: 'id,created_at,approved_at,customer_released_at,uploaded_role', filters: [['order_id', 'eq', order.id]], order: [{ column: 'created_at', ascending: false }], limit: PHOTOS_PER_ORDER,
  });
  const [review] = staff ? await db.select<{ rating: number; comment: string | null; updated_at: string }>('order_reviews', { columns: 'rating,comment,updated_at', filters: [['order_id', 'eq', order.id]], limit: 1 }) : [];
  const facts = staff ? await orderFacts(db, order.id) : null;
  const portal = staff && (await readFlag(fc.env, CUSTOMER_AREA_FLAG)).enabled;
  return {
    enabled: true,
    role: staff ? 'staff' : 'partner',
    production_status: order.production_status,
    shipping_status: order.shipping_status,
    carrier: order.carrier,
    tracking_number: order.tracking_number,
    shipped_at: order.shipped_at,
    delivered_at: order.delivered_at,
    photos: photos.map((p) => ({ id: p.id, created_at: p.created_at, approved: p.approved_at !== null, by: p.uploaded_role === 'partner' ? 'partner' : 'staff', ...(portal ? { released: p.customer_released_at !== null } : {}) })),
    ...(staff ? { mails: await mailsOf(db, order.id), review: review ? { rating: review.rating, comment: review.comment, at: review.updated_at } : null, no_requests: facts?.email ? await withdrawn(db, facts.email) : null } : {}),
  };
}

async function readBytes(request: Request, max: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length') ?? 0) > max || !request.body) {
    await request.body?.cancel().catch(() => {});
    return null;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

async function addPhoto(request: Request, fc: FnContext, db: Db, order: Order): Promise<string | null> {
  if (!fc.env.PRIVATE_FILES) return 'storage_missing';
  if ((request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() !== 'image/jpeg') return 'not_a_jpeg';
  const raw = await readBytes(request, PHOTO_MAX_BYTES);
  if (!raw) return 'too_large';
  const photo = cleanJpeg(raw);
  if (!photo) return 'not_a_jpeg';
  const stored = await db.select('order_photos', { columns: 'id', filters: [['order_id', 'eq', order.id]], limit: PHOTOS_PER_ORDER });
  if (stored.length >= PHOTOS_PER_ORDER) return 'too_many';
  const staff = fc.auth?.staff === true;
  const at = fc.now().toISOString();
  const id = fc.uuid();
  const key = `orders/${order.id}/photos/${id}.jpg`;
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', photo))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await fc.env.PRIVATE_FILES.put(key, photo, { httpMetadata: { contentType: 'image/jpeg' } });
  await db.insert('order_photos', { id, order_id: order.id, r2_key: key, size: photo.byteLength, sha256: hash, uploaded_by: fc.principal.kind === 'user' ? fc.principal.uid : null, uploaded_role: staff ? 'staff' : 'partner', approved_at: staff ? at : null, created_at: at });
  return null;
}

async function photoOf(db: Db, order: Order, id: unknown): Promise<{ id: string; r2_key: string } | null> {
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) return null;
  return (await db.select<{ id: string; r2_key: string }>('order_photos', { columns: 'id,r2_key', filters: [['id', 'eq', id.toLowerCase()], ['order_id', 'eq', order.id]], limit: 1 }))[0] ?? null;
}

/** null when it was carried out, else the refusal. */
async function act(fc: FnContext, db: Db, order: Order, body: Record<string, unknown>): Promise<Response | null> {
  const staff = fc.auth?.staff === true;
  const now = fc.now();
  switch (body.action) {
    case 'in_production':
    case 'ready': {
      const result = await setProduction(fc.env, db, order.id, body.action, now);
      const code = REFUSED[result];
      return code ? refuse(code, result) : null;
    }
    case 'no_requests': {
      if (!staff) return refuse(403, 'forbidden');
      const facts = await orderFacts(db, order.id);
      if (!facts?.email) return refuse(409, 'no_recipient');
      return (await withdraw(db, facts)) ? null : refuse(500, 'not_stored');
    }
    case 'shipped':
    case 'delivered':
    case 'details': {
      const carrier = shippingText(body.carrier, CARRIER_MAX);
      const tracking = shippingText(body.tracking_number, TRACKING_MAX);
      if (carrier === undefined || tracking === undefined) return refuse(400, 'bad_text');
      const status = body.action === 'details' ? order.shipping_status : body.action;
      const result = await setShipping(fc.env, db, order.id, {
        status,
        ...('carrier' in body ? { carrier } : {}),
        ...('tracking_number' in body ? { tracking_number: tracking } : {}),
        forward_only: !staff,
      }, now);
      const code = REFUSED[result];
      if (code) return refuse(code, result);
      // After the answer; the dispatcher does what fails here.
      fc.ctx.waitUntil(refreshShippedCard(fc.env, makePorts(fc.env), order.id).catch((error: unknown) => {
        console.error(formatLogLine(LOG_PREFIX, 'fn order updates', { order_id: order.id, action: 'refresh_card' }), describeError(error));
      }));
      return null;
    }
    case 'undo': {
      if (!staff) return refuse(403, 'forbidden');
      const early = order.production_status === null || order.production_status === 'pending';
      if (order.shipping_status === null && early) return null;
      const result = order.shipping_status === null ? await setProduction(fc.env, db, order.id, null, now) : await setShipping(fc.env, db, order.id, { status: order.shipping_status === 'delivered' ? 'shipped' : null, forward_only: false }, now);
      const code = REFUSED[result];
      return code ? refuse(code, result) : null;
    }
    case 'approve_photo':
    case 'remove_photo': {
      if (!staff) return refuse(403, 'forbidden');
      const photo = await photoOf(db, order, body.photo_id);
      if (!photo) return refuse(404, 'not_found');
      if (body.action === 'approve_photo') {
        await db.update('order_photos', { approved_at: now.toISOString() }, { filters: [['id', 'eq', photo.id]] });
        return null;
      }
      await fc.driver.all({ sql: 'DELETE FROM "order_photos" WHERE "id" = ?', params: [photo.id] });
      await fc.env.PRIVATE_FILES?.delete(photo.r2_key);
      return null;
    }
    case 'release_photo':
    case 'withdraw_photo': {
      if (!staff) return refuse(403, 'forbidden');
      const release = body.action === 'release_photo';
      if (release && !(await readFlag(fc.env, CUSTOMER_AREA_FLAG)).enabled) return refuse(409, 'switched_off');
      const photo = await photoOf(db, order, body.photo_id);
      if (!photo) return refuse(404, 'not_found');
      // Only a photo staff have agreed to; the condition is part of the write.
      const written = await db.update('order_photos', { customer_released_at: release ? now.toISOString() : null }, { filters: [['id', 'eq', photo.id], ...(release ? [['approved_at', 'gte', '1970-01-01T00:00:00Z'] as const] : [])], returning: 'id' });
      return written.length > 0 ? null : refuse(409, 'not_approved');
    }
    default:
      return refuse(400, 'bad_action');
  }
}

export async function orderUpdates(request: Request, rest: string, fc: FnContext): Promise<Response> {
  const refused = roleGate(fc, 'STAFF_OR_PARTNER', BODIES);
  if (refused) return refused;
  if ((rest !== '' && rest !== '/photo') || (request.method !== 'GET' && request.method !== 'POST')) return refuse(rest === '' || rest === '/photo' ? 405 : 404, 'not_found');
  if (!(await readFlag(fc.env, ORDER_FLAG)).enabled) return request.method === 'GET' && rest === '' ? answer(200, { enabled: false } satisfies OrderUpdatesState) : refuse(409, 'switched_off');
  const db = callDb(fc);
  const query = new URL(request.url).searchParams;

  if (request.method === 'GET') {
    const order = await loadOrder(db, fc, query.get('order'));
    if (!order) return refuse(404, 'not_found');
    if (rest === '') return answer(200, await state(db, fc, order));
    const photo = await photoOf(db, order, query.get('photo'));
    const file = photo && fc.env.PRIVATE_FILES ? await fc.env.PRIVATE_FILES.get(photo.r2_key) : null;
    if (!file) return refuse(404, 'not_found');
    return new Response(file.body, { headers: { ...NO_STORE, 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
  }

  let body: Record<string, unknown> = {};
  if (rest === '') {
    const read = await readJsonObject(request, 8 * 1024);
    if (!read.ok) return refuse(read.reason === 'too_large' ? 413 : 400, read.reason);
    body = read.value;
  }
  const order = await loadOrder(db, fc, rest === '' ? (typeof body.order_id === 'string' ? body.order_id : null) : query.get('order'));
  if (!order) return refuse(404, 'not_found');
  let problem: Response | null;
  if (rest === '/photo') {
    const code = await addPhoto(request, fc, db, order);
    problem = code ? refuse(code === 'too_large' ? 413 : code === 'too_many' ? 409 : code === 'storage_missing' ? 503 : 400, code) : null;
  } else problem = await act(fc, db, order, body);
  const known = ['in_production', 'ready', 'no_requests', 'shipped', 'delivered', 'details', 'undo', 'approve_photo', 'remove_photo', 'release_photo', 'withdraw_photo'];
  console.log(formatLogLine(LOG_PREFIX, 'fn order updates', { order_id: order.id, action: rest === '/photo' ? 'photo' : known.includes(String(body.action)) ? String(body.action) : 'unknown', status: problem?.status ?? 200 }));
  if (problem) return problem;
  return answer(200, await state(db, fc, (await loadOrder(db, fc, order.id)) ?? order));
}
