// Cost per part by batch size (roadmap WP 10.4): the setup cost is spread over the batch. Pure, units in field names.
// All amounts are the visitor's own figures; none of them is stored, sent or handed to the quote form.
//
//   k(n) = setup / n + piece
// A setup cost belongs to the batch and is spread over its parts (AccountingTools, Racklify). A later version in
// another language has to pass middleware/tools/expected/price-break.json.

export interface PriceBreakInput { setup_eur: number; piece_eur: number; quantity_pcs: number }
export interface PriceBreakResult { unit_cost_eur: number; batch_cost_eur: number; setup_share_eur: number; setup_share_percent: number }

/** null for a negative amount, two amounts of zero, or a quantity that is not a whole number above zero. */
export function priceBreak(i: PriceBreakInput): PriceBreakResult | null {
  const { setup_eur: s, piece_eur: p, quantity_pcs: n } = i;
  if (![s, p, n].every(Number.isFinite) || s < 0 || p < 0 || s + p <= 0 || !Number.isInteger(n) || n < 1) return null;
  const share = s / n;
  return { unit_cost_eur: share + p, batch_cost_eur: s + p * n, setup_share_eur: share, setup_share_percent: (100 * share) / (share + p) };
}
