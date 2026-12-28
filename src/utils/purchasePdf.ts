// What the order PDF of the dashboard says about a customer's purchase order (roadmap WP 8.2).
import type { StaffPurchase } from '../../workers/shared/src/business/purchase-terms';

/** null: the usual terms. */
export function purchasePdfLines(terms: StaffPurchase['terms']): { number: string; payment: string } | null {
  return terms ? { number: terms.po_number, payment: `By invoice within ${Number(terms.payment_days)} days, purchase order ${terms.po_number}` } : null;
}
