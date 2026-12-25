// Order updates (roadmap WP 4.4 and 7.5): the kinds and states of the mails about an order (table order_mails), the
// delivery states of an order, and the limits of what staff and partners enter. Pure and without imports, so the
// dashboard and the partner portal use it as well. The code that sends is in workers/ops/src/orders/.
//
// Rules
//   - One row per order and kind for ever, whatever happens to the status afterwards: that is what "once" means. Only a
//     mail that was never sent, because its card was rejected or ran out, starts over with a new change.
//   - orders.production_status keeps its four values; what happens after 'ready' is orders.shipping_status.
//   - None of these lists is a CHECK in the database.

export const ORDER_MAIL_KINDS = ['order_confirmed', 'order_in_production', 'order_shipped', 'order_delivered', 'review_request', 'reorder_reminder'] as const;
export type OrderMailKind = (typeof ORDER_MAIL_KINDS)[number];

/**
 * new       taken up, nothing has left yet
 * waiting   a card waits for approval (draft_id)
 * sent      handed to the mail provider (provider_ref)
 * failed    given up (error)
 * skipped   there is nobody to write to (error)
 * prepared  due, but the page it links to does not exist yet
 */
export type OrderMailStatus = 'new' | 'waiting' | 'sent' | 'failed' | 'skipped' | 'prepared';

export const ORDER_MAIL_LABELS: Readonly<Record<OrderMailKind, string>> = {
  order_confirmed: 'Order confirmed',
  order_in_production: 'In production',
  order_shipped: 'Shipped',
  order_delivered: 'Delivered',
  review_request: 'Request for a rating',
  reorder_reminder: 'Reorder reminder',
};

export type ShippingStatus = 'shipped' | 'delivered';

export const CARRIER_MAX = 60;
export const TRACKING_MAX = 60;
/** Names offered in the form; any other name can be typed. */
export const CARRIER_SUGGESTIONS: readonly string[] = ['ACS', 'DB Schenker', 'DHL', 'DPD', 'FedEx', 'GLS', 'TNT', 'UPS'];
const PLAIN_RE = /^[^\u0000-\u001f\u007f<>]*$/;

/** One line without markup, or null; undefined when it cannot be accepted. */
export function shippingText(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (t === '') return null;
  return t.length <= max && PLAIN_RE.test(t) && !/https?:|www\./i.test(t) ? t : undefined;
}

/** Largest photo the server accepts; the browser makes a smaller one before the upload. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTOS_PER_ORDER = 5;

export const LOW_RATING = 3;
export const COMMENT_MAX = 2000;

/** What GET /functions/v1/order-updates?order=<id> answers. */
export type OrderUpdatesState =
  | { enabled: false }
  | {
      enabled: true;
      role: 'staff' | 'partner';
      production_status: string | null;
      shipping_status: ShippingStatus | null;
      carrier: string | null;
      tracking_number: string | null;
      shipped_at: string | null;
      delivered_at: string | null;
      photos: Array<{ id: string; created_at: string; approved: boolean; by: 'staff' | 'partner'; /** Staff only, while the customer area is on: the customer sees it in the portal. */ released?: boolean }>;
      /** Staff only. */
      mails?: Array<{ kind: OrderMailKind; status: OrderMailStatus; error: string | null; run_id: string | null; at: string }>;
      /** Staff only. */
      review?: { rating: number; comment: string | null; at: string } | null;
      /** Staff only. The customer wants no requests for a rating; null: there is no address. */
      no_requests?: boolean | null;
    };
