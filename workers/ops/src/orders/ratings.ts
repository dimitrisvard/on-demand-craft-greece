// Low ratings and the messages that come with them, to the owner (roadmap WP 7.5).
//
//   announceRating()   at once, from the rating page (data-plane/functions/order-review.ts)
//   sweepRatings()     dispatcher job: what Telegram did not take then
//
// Rule: order_reviews.rating_told_at and comment_told_at are set only when the notice got through (notify() never
// throws, it answers 'failed'), so a customer's complaint is not lost in an outage. The comment never reaches a log line.

import { LOW_RATING } from '../../../shared/src/business/order-mails';
import type { Filter } from '../db/postgrest';
import type { OpsEnv } from '../env';
import { notifyVia } from '../notify/index';
import type { Ports } from '../ports/index';
import { orderFacts, type OrderFacts } from './facts';

/** The page itself has had this long. */
export const TELL_AGAIN_AFTER_MS = 5 * 60_000;
const TELL_WITHIN_MS = 30 * 86_400_000;
const MAX = 25;

export const orderPage = (env: Pick<OpsEnv, 'SITE_ORIGIN'>, id: string): string => `${env.SITE_ORIGIN.replace(/\/+$/, '')}/dashboard/orders/${id}`;

/** comment null: the rating alone. False: the owner does not have it yet. */
export async function announceRating(env: OpsEnv, ports: Ports, o: Pick<OrderFacts, 'id' | 'number' | 'company'>, rating: number, comment: string | null): Promise<boolean> {
  const what = comment === null ? `Rating ${rating} of 5 for order ${o.number}` : `Message with the rating ${rating} of 5 for order ${o.number}`;
  const told = await notifyVia(env, ports, {
    type: 'low_rating',
    content: { text: `${what}${o.company ? ` (${o.company})` : ''}${comment === null ? '.' : `:\n\n${comment}`}\n\n${orderPage(env, o.id)}` },
    subject: { type: 'order', id: o.id },
    key: `review:${o.id}:${comment === null ? 'rating' : 'comment'}`,
    retried: true,
  });
  if (told.outcome === 'failed') return false;
  const at = ports.clock.now().toISOString();
  // The message names the rating too.
  await ports.db.update('order_reviews', { rating_told_at: at, ...(comment === null ? {} : { comment_told_at: at }) }, { filters: [['order_id', 'eq', o.id]] });
  return true;
}

export async function sweepRatings(env: OpsEnv, ports: Ports, now: Date): Promise<number> {
  const recent: Filter[] = [['updated_at', 'gte', new Date(now.getTime() - TELL_WITHIN_MS).toISOString()], ['updated_at', 'lt', new Date(now.getTime() - TELL_AGAIN_AFTER_MS).toISOString()]];
  const read = (filters: Filter[]) => ports.db.select<{ order_id: string; rating: number; comment: string | null }>('order_reviews', { columns: 'order_id,rating,comment', filters: [...filters, ...recent], limit: MAX });
  const comments = await read([['commented_at', 'gte', '1970-01-01T00:00:00Z'], ['comment_told_at', 'is', null]]);
  const ratings = await read([['rating', 'lt', LOW_RATING + 1], ['rating_told_at', 'is', null]]);
  const done = new Set(comments.map((r) => r.order_id));
  let n = 0;
  for (const r of [...comments, ...ratings.filter((x) => !done.has(x.order_id)).map((x) => ({ ...x, comment: null }))]) {
    const order = await orderFacts(ports.db, r.order_id);
    if (order && (await announceRating(env, ports, order, r.rating, r.comment))) n++;
  }
  return n;
}
