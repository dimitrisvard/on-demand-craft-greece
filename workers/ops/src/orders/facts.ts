// What a mail about an order needs to know (roadmap WP 4.4 and 7.5). Read again for every mail; never logged.

import { isHttpsUrl } from '../../../shared/src/flags/registry';
import type { OrderMailKind } from '../../../shared/src/business/order-mails';
import { requestLanguage, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import type { AgentFlag } from '../agents/flags';
import { partsOf } from '../data-plane/rfq-notify';
import { hasWonQuote, orderItems } from '../db/repos/orders';
import type { Db, Row } from '../db/postgrest';

export const ORDER_FLAG = 'agent.order_updates' as const;

export interface OrderFacts {
  id: string;
  /** What the customer knows the order by. */
  number: string;
  company: string;
  /** null: there is nobody to write to. */
  email: string | null;
  name: string;
  language: CustomerLanguage;
  /** The customer can sign in and see the order. */
  has_account: boolean;
  /** The customer accepted a quote of ours, so a confirmation states nothing new. */
  quoted: boolean;
  rfq_id: string | null;
  status: string;
  production_status: string | null;
  shipping_status: string | null;
  carrier: string | null;
  tracking_number: string | null;
  delivered_at: string | null;
  items: Array<{ name: string; quantity: number | null }>;
}

const EMAIL_RE = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;
const ORDER_COLUMNS = 'id,po_number,from_rfq_number,rfq_id,customer_id,status,production_status,shipping_status,carrier,tracking_number,delivered_at';

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const emailOf = (v: unknown): string | null => { const e = str(v); return e && e.length <= 254 && EMAIL_RE.test(e) ? e : null; };

async function byId(db: Db, table: string, columns: string, id: unknown): Promise<Row | null> {
  if (typeof id !== 'string') return null;
  return (await db.select(table, { columns, filters: [['id', 'eq', id]], limit: 1 }))[0] ?? null;
}

export async function orderFacts(db: Db, id: string): Promise<OrderFacts | null> {
  const order = await byId(db, 'orders', ORDER_COLUMNS, id);
  if (!order) return null;
  const rfqId = str(order.rfq_id);
  const rfq = await byId(db, 'rfqs', 'id,status,company_name,contact_first_name,contact_last_name,contact_email,country,parts_details', rfqId);
  const customer = await byId(db, 'customers', 'id,company_name,contact_name,first_name,last_name,email,country,user_id', order.customer_id);
  const source = rfq ? (await db.select('lead_attribution', { columns: 'language', filters: [['subject_type', 'eq', 'rfq'], ['subject_id', 'eq', String(rfq.id)]], limit: 1 }))[0] : undefined;
  const fromRfq = emailOf(rfq?.contact_email);
  // The name belongs to the address: never the contact of one with the address of the other.
  const name = fromRfq
    ? [str(rfq?.contact_first_name), str(rfq?.contact_last_name)].filter(Boolean).join(' ')
    : [str(customer?.first_name), str(customer?.last_name)].filter(Boolean).join(' ') || (str(customer?.contact_name) ?? '');
  const stored = await orderItems(db, id);
  const items = stored.length > 0
    ? stored.map((i) => ({ name: i.product_name, quantity: Number.isFinite(Number(i.quantity)) ? Number(i.quantity) : null }))
    : partsOf(rfq?.parts_details).map((p) => ({ name: p.name, quantity: p.quantity }));
  return {
    id,
    number: str(order.po_number) ?? str(order.from_rfq_number) ?? `PO-${id.slice(0, 8).toUpperCase()}`,
    company: str(rfq?.company_name) ?? str(customer?.company_name) ?? '',
    email: fromRfq ?? emailOf(customer?.email),
    name,
    language: requestLanguage({ language: source?.language, partsDetails: rfq?.parts_details, country: rfq?.country ?? customer?.country }),
    has_account: Boolean(str(customer?.user_id)),
    quoted: Boolean(rfq) && (rfq?.status === 'approved' || (await hasWonQuote(db, String(rfq?.id)))),
    rfq_id: rfqId,
    status: String(order.status ?? ''),
    production_status: str(order.production_status),
    shipping_status: str(order.shipping_status),
    carrier: str(order.carrier),
    tracking_number: str(order.tracking_number),
    delivered_at: str(order.delivered_at),
    items,
  };
}

/** Whether what the mail says is (still) so. A card can wait for days, and a status can be taken back. */
export function stillTrue(kind: OrderMailKind, o: Pick<OrderFacts, 'status' | 'production_status' | 'shipping_status'>): boolean {
  if (o.status === 'cancelled') return false;
  switch (kind) {
    case 'order_confirmed':
      return o.shipping_status === null;
    case 'order_in_production':
      return o.production_status === 'in_production' && o.shipping_status === null;
    case 'order_shipped':
      return o.shipping_status === 'shipped';
    case 'order_delivered':
    case 'review_request':
    case 'reorder_reminder':
      return o.shipping_status === 'delivered';
  }
}

/** The settings of the flag; a value that is missing or no use counts as not set. */
export interface OrderSettings {
  /** Every mail waits as a card unless the owner has said no. */
  confirm: boolean;
  review_after_days: number | null;
  reorder_after_months: number | null;
  google_url: string | null;
  trustpilot_url: string | null;
}

export function orderSettings(flag: Pick<AgentFlag, 'value'>): OrderSettings {
  const v = flag.value;
  const count = (x: unknown, max: number): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 1 && x <= max ? x : null);
  return {
    confirm: v.confirm !== false,
    review_after_days: count(v.review_after_days, 60),
    reorder_after_months: count(v.reorder_after_months, 36),
    google_url: isHttpsUrl(v.google_review_url) ? v.google_review_url : null,
    trustpilot_url: isHttpsUrl(v.trustpilot_review_url) ? v.trustpilot_review_url : null,
  };
}

export interface OrderPhoto extends Row {
  id: string;
  r2_key: string;
  size: number;
}

/** The newest photo staff agreed to. */
export async function mailPhoto(db: Db, orderId: string): Promise<OrderPhoto | null> {
  const rows = await db.select<OrderPhoto>('order_photos', {
    columns: 'id,r2_key,size',
    filters: [['order_id', 'eq', orderId], ['approved_at', 'gte', '1970-01-01T00:00:00Z']],
    order: [{ column: 'created_at', ascending: false }],
    limit: 1,
  });
  return rows[0] ?? null;
}
