// "No more e-mails like this" (roadmap WP 7.5): the request for a rating tells the customer to answer when he wants none.
// Staff record that on the order page; it is a withdrawal of marketing_email in the table consents, so it also stops
// the reorder reminder and every other mail that asks for this consent.

import { consentEmail } from '../../../shared/src/business/consent';
import { hasConsent, recordConsent } from '../business/records';
import type { Db } from '../db/postgrest';
import type { OrderFacts } from './facts';

/** The newest entry for this address is a withdrawal. Somebody who was never asked has withdrawn nothing. */
export async function withdrawn(db: Db, email: string): Promise<boolean> {
  const address = consentEmail(email);
  if (!address) return false;
  const any = await db.select('consents', { columns: 'id', filters: [['email', 'eq', address], ['purpose', 'eq', 'marketing_email']], limit: 1 });
  return any.length > 0 && !(await hasConsent(db, address, 'marketing_email'));
}

/** False when it could not be stored. */
export async function withdraw(db: Db, o: Pick<OrderFacts, 'email' | 'language'>): Promise<boolean> {
  if (!o.email) return false;
  if (await withdrawn(db, o.email)) return true;
  // The text he answered: order_review.once in his language (customer-messages.js).
  return recordConsent(db, { email: o.email, purpose: 'marketing_email', granted: false, source: 'staff', text_version: `order_review_once_v1.${o.language}` });
}
