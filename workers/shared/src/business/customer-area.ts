// Customer area of the portal (roadmap WP 8.1): the steps of an order, the parts library and what the pages receive.
// Pure and without database access, so the server, the pages and the tests use the same rules. The rows are read by
// workers/ops/src/customer-area/.
//
// Rules
//   - Steps: the ones the status mails announce (order-mails.ts). A step that was taken back is open again, whatever the
//     events say; a step without a recorded time is shown without a date, never with an invented one.
//   - A part is known by the exact SHA-256 of its file and by nothing else: a re-exported file is another part.
//   - The part file of a line: the best kind among its files (3D model, then DXF/DWG, then PDF or picture, then the rest).
//     The other files of the line come with it. Files that name no part belong to the only part of a request; in a
//     request with several parts they are listed without quantity and price.
//   - Price: only from an order of the customer or from a quote that was sent to him, always with day and quantity. None
//     when the line has several part files (the price is for all of them) or when it cannot be matched without doubt.
//     A quote sent by hand counts with the prices kept at the sending (quote_sent_prices). One from before these were
//     kept counts only while the request was not changed afterwards: nobody could say which price that quote had.
//   - Files of the same name with other content are other files (a new revision of a drawing): each is listed.

import type { OrderMailKind } from './order-mails';
import { carriesAddedMark, docOfName } from './quality-docs';
import { offerDay, surchargePartOf } from './quote-options';
import { partsTotal, quotedByStatus } from './quoted';

export const CUSTOMER_AREA_FLAG = 'portal.customer_area' as const;
export const CUSTOMER_AREA_URL = '/functions/v1/customer-area';

// ----- steps of an order -----

export const ORDER_STEPS = ['confirmed', 'in_production', 'shipped', 'delivered'] as const;
export type OrderStep = (typeof ORDER_STEPS)[number];

export interface TimelineEntry {
  step: OrderStep;
  done: boolean;
  /** null: not reached, or reached without a recorded time. */
  at: string | null;
  /** When the mail about this step was sent to the customer. */
  mailed_at: string | null;
}

export interface OrderState {
  status?: unknown;
  production_status?: unknown;
  shipping_status?: unknown;
  created_at?: unknown;
  shipped_at?: unknown;
  delivered_at?: unknown;
}
export interface StatusEvent { payload?: unknown; created_at: string }
export interface SentMail { kind: string; sent_at: string | null }

const STEP_MAIL: Readonly<Record<OrderStep, OrderMailKind>> = { confirmed: 'order_confirmed', in_production: 'order_in_production', shipped: 'order_shipped', delivered: 'order_delivered' };
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** How many steps the order has reached (1 = confirmed). */
export function reachedSteps(o: OrderState): number {
  if (o.shipping_status === 'delivered') return 4;
  if (o.shipping_status === 'shipped') return 3;
  return o.production_status === 'in_production' || o.production_status === 'ready' || o.production_status === 'completed' ? 2 : 1;
}

/** `events`: order_status_changed of this order; `mails`: its order_mails with status sent. */
export function orderTimeline(o: OrderState, events: readonly StatusEvent[], mails: readonly SentMail[]): TimelineEntry[] {
  const reached = reachedSteps(o);
  const started = events.filter((e) => isObject(e.payload) && e.payload.production_status === 'in_production').map((e) => e.created_at).sort().at(-1) ?? null;
  const at: Record<OrderStep, string | null> = { confirmed: text(o.created_at), in_production: started, shipped: text(o.shipped_at), delivered: text(o.delivered_at) };
  return ORDER_STEPS.map((step, i) => {
    const done = i < reached;
    return { step, done, at: done ? at[step] : null, mailed_at: done ? (mails.find((m) => m.kind === STEP_MAIL[step])?.sent_at ?? null) : null };
  });
}

// ----- parts library -----

export interface LibraryRfq {
  id: string;
  rfq_number: string | null;
  status: string | null;
  currency: string | null;
  created_at: string | null;
  updated_at: string | null;
  parts_details: unknown;
}
export interface LibraryFile {
  id: string;
  rfq_id: string;
  part_id: string | null;
  file_name: string;
  file_path: string;
  /** null: not known yet, or it cannot be read. */
  sha256: string | null;
  /** The file cannot be read from our storage (or is too large); it is not "not known yet". */
  unavailable?: boolean;
}
export interface LibraryOrder { id: string; rfq_id: string | null; po_number: string | null; status: string | null; currency: string | null; created_at: string | null }
export interface LibraryItem { order_id: string; product_name: string | null; quantity: number | null; unit_price: number | null }
/** The latest quote of a request that was e-mailed (quote_workflows). */
export interface LibraryOffer { rfq_id: string; offer_date: string | null; created_at: string | null; pricing: unknown }
/** The latest quote_sent event of a request, or its row in quote_sent_prices (then with `prices`: SentPrice[]). */
export interface LibrarySent { rfq_id: string; created_at: string; currency?: string | null; prices?: unknown }
/** One line of quote_sent_prices.prices. */
export interface SentPrice { part_id: string | null; quantity: number; unit_price: number }

export interface LibraryRows {
  rfqs: readonly LibraryRfq[];
  files: readonly LibraryFile[];
  orders: readonly LibraryOrder[];
  items: readonly LibraryItem[];
  offers: readonly LibraryOffer[];
  sent: readonly LibrarySent[];
}

/** The last price of a part. It says what was agreed or offered then; it is never an offer. */
export interface LastPrice { unit_price: number; quantity: number; currency: string; day: string; source: 'order' | 'quote' }
export interface PartUse { rfq_id: string; rfq_number: string | null; order_id: string | null; order_number: string | null; quantity: number | null; day: string | null }
/** rfq_number: the request it came with; it tells files of the same name apart. */
export interface PartFile { id: string; name: string; path: string; rfq_number: string | null }

/** One entry per exact file. */
export interface LibraryPart {
  sha256: string;
  file: PartFile;
  /** Drawings and other files that came with it, one per name and content; without a hash yet, one per file. */
  other_files: PartFile[];
  last_price: LastPrice | null;
  /** Newest first. */
  uses: PartUse[];
}

export interface PartsLibrary {
  parts: LibraryPart[];
  /** Part files whose hash is not computed yet. */
  pending: number;
  /** Part files that cannot be read from our storage. */
  unavailable: number;
}

/** What GET <CUSTOMER_AREA_URL>/parts answers: without the hashes. */
export interface PartsAnswer { parts: Array<Omit<LibraryPart, 'sha256'>>; pending: number; unavailable: number }

const KINDS: readonly RegExp[] = [
  /\.(step|stp|iges|igs|x_t|x_b|sldprt|sldasm|ipt|iam|prt|asm|sat|jt|catpart|catproduct|3dm|f3d|3mf|stl|obj)$/i,
  /\.(dxf|dwg)$/i,
  /\.(pdf|png|jpe?g|webp|tiff?|bmp|heic)$/i,
];
const rank = (name: string): number => { const i = KINDS.findIndex((k) => k.test(name)); return i < 0 ? KINDS.length : i; };

function json(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

type Part = Record<string, unknown>;

/** The parts of a request without the lines we added ourselves: the minimum order surcharge and quality documents (WP 4.5). */
export function realParts(partsDetails: unknown): Part[] {
  const v = json(partsDetails);
  return Array.isArray(v) ? v.filter(isObject).filter((p) => !carriesAddedMark(p)) : [];
}

const SURCHARGE_NAME = surchargePartOf(0).product_name;

/** The same for the items of an order without a request: an item keeps nothing but the name of such a line. */
export const realItems = <T extends { product_name: string | null }>(items: readonly T[]): T[] => items.filter((i) => i.product_name !== SURCHARGE_NAME && docOfName(i.product_name) === null);

/** What quote_sent_prices keeps of a request when staff mark it as sent: the lines that have a price. */
export function sentPrices(partsDetails: unknown): SentPrice[] {
  return realParts(partsDetails).flatMap((p) => {
    const quantity = count(p.quantity);
    const unit_price = count(p.unit_price);
    return quantity !== null && unit_price !== null ? [{ part_id: typeof p.id === 'string' ? p.id : null, quantity, unit_price }] : [];
  });
}

/** The line of a part among the prices as sent; a part without an id only when there is no other. */
function sentPriceOf(part: Part, parts: Part[], prices: unknown): Record<string, unknown> | null {
  const v = json(prices);
  const lines = Array.isArray(v) ? v.filter(isObject) : [];
  const same = typeof part.id === 'string' ? lines.filter((l) => l.part_id === part.id) : parts.length === 1 && lines.length === 1 && lines[0].part_id === null ? lines : [];
  return same.length === 1 ? same[0] : null;
}

const count = (v: unknown): number | null => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n > 0 ? n : null; };
const day = (v: unknown): string | null => { const d = String(v ?? '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null; };

/** A request with a quote or an order counts; a draft that nobody priced does not. */
export function isQuotedOrOrdered(r: Pick<LibraryRfq, 'status' | 'parts_details'>, evidence: boolean): boolean {
  return evidence || quotedByStatus(r.status, r.parts_details) || ((r.status === 'approved' || r.status === 'rejected') && partsTotal(r.parts_details) > 0);
}

/** An edit in this time after a quote that was sent by hand still belongs to the sending. */
export const SENT_TOLERANCE_MS = 10 * 60_000;

interface Line { files: LibraryFile[]; part: Part | null }

function linesOf(parts: Part[], files: LibraryFile[]): Line[] {
  const ids = new Set(parts.map((p) => p.id).filter((id) => typeof id === 'string'));
  const lines: Line[] = parts.map((part) => ({ part, files: files.filter((f) => f.part_id !== null && f.part_id === part.id) }));
  const loose = files.filter((f) => f.part_id === null || !ids.has(f.part_id));
  if (loose.length > 0) {
    if (parts.length === 1) lines[0].files.push(...loose);
    else lines.push({ part: null, files: loose });
  }
  return lines.filter((l) => l.files.length > 0);
}

/** The order items with this name, when exactly one part and one item carry it. */
function itemOf(part: Part, parts: Part[], items: readonly LibraryItem[]): LibraryItem | null {
  if (parts.length === 1 && items.length === 1) return items[0];
  const name = text(part.product_name);
  if (name === null || parts.filter((p) => text(p.product_name) === name).length !== 1) return null;
  const same = items.filter((i) => text(i.product_name) === name);
  return same.length === 1 ? same[0] : null;
}

/** The quantity of a part in the order, when an item names the part without doubt. */
export const orderedQuantity = (part: Part, parts: Part[], items: readonly LibraryItem[]): number | null => count(itemOf(part, parts, items)?.quantity);

const currencyOf = (v: unknown): string => (typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : 'EUR');

function priceOf(unit: unknown, quantity: unknown, currency: unknown, on: string | null, source: LastPrice['source']): LastPrice | null {
  const u = count(unit);
  const q = count(quantity);
  return u !== null && q !== null && on !== null ? { unit_price: u, quantity: q, currency: currencyOf(currency), day: on, source } : null;
}

/** Later day first; on the same day the order. */
const later = (a: LastPrice | null, b: LastPrice | null): LastPrice | null =>
  !a ? b : !b ? a : b.day > a.day || (b.day === a.day && b.source === 'order' && a.source === 'quote') ? b : a;

function group<T, K extends string>(rows: readonly T[], key: (r: T) => K | null): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (k !== null) out.set(k, [...(out.get(k) ?? []), r]);
  }
  return out;
}

const fileOf = (f: LibraryFile, rfq: LibraryRfq): PartFile => ({ id: f.id, name: f.file_name, path: f.file_path, rfq_number: rfq.rfq_number });
const contentOf = (f: LibraryFile): string => `${f.file_name}\n${f.sha256 ?? f.id}`;

/** The library of one customer. The rows must already be his own: nothing is checked here. */
export function partsLibrary(rows: LibraryRows): PartsLibrary {
  const files = group(rows.files, (f) => f.rfq_id);
  const items = group(rows.items, (i) => i.order_id);
  const orders = group(rows.orders.filter((o) => o.status !== 'cancelled'), (o) => o.rfq_id);
  const offers = new Map(rows.offers.map((o) => [o.rfq_id, o]));
  const sent = new Map<string, LibrarySent>();
  for (const s of rows.sent) if (s.prices !== undefined || sent.get(s.rfq_id)?.prices === undefined) sent.set(s.rfq_id, s);
  const found = new Map<string, LibraryPart>();
  const listed = new Map<string, Set<string>>();
  let pending = 0;
  let unavailable = 0;

  for (const rfq of [...rows.rfqs].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))) {
    const own = [...(orders.get(rfq.id) ?? [])].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
    const offer = offers.get(rfq.id);
    const bySent = sent.get(rfq.id);
    const sentAt = bySent?.created_at;
    if (!isQuotedOrOrdered(rfq, own.length > 0 || offer !== undefined || sentAt !== undefined)) continue;
    const parts = realParts(rfq.parts_details);
    const pricing = json(offer?.pricing);
    const offered = isObject(pricing) && Array.isArray(pricing.lines) ? pricing.lines.filter(isObject) : [];
    const byHand = !offer && sentAt !== undefined && Date.parse(String(rfq.updated_at)) <= Date.parse(sentAt) + SENT_TOLERANCE_MS;

    for (const line of linesOf(parts, files.get(rfq.id) ?? [])) {
      const best = Math.min(...line.files.map((f) => rank(f.file_name)));
      const main = line.files.filter((f) => rank(f.file_name) === best);
      const hashes = new Set(main.map((f) => f.sha256 ?? `?${f.id}`));
      let price: LastPrice | null = null;
      const uses: PartUse[] = [];
      for (const order of own) {
        const item = line.part ? itemOf(line.part, parts, items.get(order.id) ?? []) : null;
        if (item) price = later(price, priceOf(item.unit_price, item.quantity, order.currency, day(order.created_at), 'order'));
        uses.push({ rfq_id: rfq.id, rfq_number: rfq.rfq_number, order_id: order.id, order_number: order.po_number, quantity: count(item?.quantity), day: day(order.created_at) });
      }
      if (line.part) {
        const id = line.part.id;
        const quoted = typeof id === 'string' ? offered.filter((l) => l.part_id === id) : [];
        if (offer && quoted.length === 1) price = later(price, priceOf(quoted[0].unit_price, quoted[0].qty, rfq.currency, offerDay(offer), 'quote'));
        if (!offer && bySent?.prices !== undefined) {
          const kept = sentPriceOf(line.part, parts, bySent.prices);
          if (kept) price = later(price, priceOf(kept.unit_price, kept.quantity, bySent.currency, day(sentAt), 'quote'));
        } else if (byHand) price = later(price, priceOf(line.part.unit_price, line.part.quantity, rfq.currency, day(sentAt), 'quote'));
      }
      if (uses.length === 0) uses.push({ rfq_id: rfq.id, rfq_number: rfq.rfq_number, order_id: null, order_number: null, quantity: count(line.part?.quantity), day: day(rfq.created_at) });

      for (const f of main) {
        if (f.sha256 === null) {
          if (f.unavailable) unavailable++;
          else pending++;
          continue;
        }
        const entry = found.get(f.sha256) ?? { sha256: f.sha256, file: fileOf(f, rfq), other_files: [], last_price: null, uses: [] };
        found.set(f.sha256, entry);
        const seen = listed.get(f.sha256) ?? new Set<string>();
        listed.set(f.sha256, seen);
        for (const o of line.files) {
          if (rank(o.file_name) === best || o.unavailable || seen.has(contentOf(o))) continue;
          seen.add(contentOf(o));
          entry.other_files.push(fileOf(o, rfq));
        }
        for (const u of uses) if (!entry.uses.some((x) => x.rfq_id === u.rfq_id && x.order_id === u.order_id)) entry.uses.push(u);
        // Several files on one line: the price is for all of them together.
        if (hashes.size === 1) entry.last_price = later(entry.last_price, price);
      }
    }
  }
  const parts = [...found.values()];
  for (const p of parts) p.uses.sort((a, b) => String(b.day ?? '').localeCompare(String(a.day ?? '')));
  return { parts, pending, unavailable };
}

// ----- what the pages receive -----

export interface AreaOrder {
  id: string;
  number: string;
  rfq_id: string | null;
  rfq_number: string | null;
  cancelled: boolean;
  created_at: string | null;
}

export interface AreaOrderDetail extends AreaOrder {
  timeline: TimelineEntry[];
  /** Only once the order is shipped. */
  carrier: string | null;
  tracking_number: string | null;
  /** Released by staff for the customer. */
  photos: Array<{ id: string; created_at: string }>;
  parts: Array<{ name: string; detail: string | null; quantity: number | null }>;
  /** The customer's own purchase order he accepted this order with (roadmap WP 8.2); null: the usual payment. */
  purchase: { po_number: string; payment_days: number; file: { id: string; name: string } | null } | null;
  can_reorder: boolean;
  /** A request made from this order that we have not answered yet. */
  open_reorder: { rfq_id: string; rfq_number: string | null } | null;
}

export interface ReorderAnswer { rfq_id: string; rfq_number: string | null; created: boolean }

/** The page of an order. */
export const orderPath = (orderId: string): string => `/customer/orders/${orderId}`;
/** The order id of such a path, or null. */
export function orderOfPath(path: string | null | undefined): string | null {
  return /^\/customer\/orders\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(path ?? '')?.[1]?.toLowerCase() ?? null;
}
