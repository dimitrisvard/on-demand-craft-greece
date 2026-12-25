// What the order PDF of the dashboard says about a customer's purchase order (roadmap WP 8.2), ready for its HTML.
import type { StaffPurchase } from '../../workers/shared/src/business/purchase-terms';
import { esc } from './offerPdfHtml';

/** null: the usual terms. */
export function purchasePdfLines(terms: StaffPurchase['terms']): { number: string; payment: string } | null {
  return terms ? { number: esc(terms.po_number), payment: `By invoice within ${Number(terms.payment_days)} days, purchase order ${esc(terms.po_number)}` } : null;
}
