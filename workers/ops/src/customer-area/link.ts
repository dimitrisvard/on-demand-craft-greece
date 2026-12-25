// The address a reorder reminder links to (roadmap WP 8.1): the page of the order in the customer portal. The page asks
// for a sign-in first; a mail never carries a sign-in link of its own, because its text waits as a card for days.
//
// null: there is no page the customer could open, and the reminder stays prepared (orders/index.ts):
//   - the flag portal.customer_area is off
//   - the customer has no account and sign-in by link (quote.no_account) is off, so he could not sign in

import { CUSTOMER_AREA_FLAG, orderPath } from '../../../shared/src/business/customer-area';
import { readFlag } from '../agents/flags';
import type { OpsEnv } from '../env';

export async function reorderLink(env: OpsEnv, orderId: string, order: { has_account: boolean }): Promise<string | null> {
  if (!(await readFlag(env, CUSTOMER_AREA_FLAG)).enabled) return null;
  if (!order.has_account && !(await readFlag(env, 'quote.no_account')).enabled) return null;
  return `${env.SITE_ORIGIN.replace(/\/+$/, '')}${orderPath(orderId)}`;
}
