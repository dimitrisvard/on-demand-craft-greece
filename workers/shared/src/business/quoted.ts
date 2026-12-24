// Was a request quoted (roadmap WP 1.1)? Decides whether an order wins a quote and a rejection loses one. Pure; the
// callers (data/rpc/order-from-quote.ts, workers/ops/src/business/row-events.ts) add the evidence of the database:
// an e-mailed quote (quote_workflows.sent_at) or a quote_sent event.
//
// rfqs.status: the dashboard sets 'sent' when staff mail the offer and 'received' ("Mark as Received") only after
// that. 'received' also stands on older requests nobody priced, so it counts only together with a price.

/** Sum of the parts' total_price (parts_details as stored or decoded); 0 for anything unreadable. */
export function partsTotal(partsDetails: unknown): number {
  let parts: unknown = partsDetails;
  if (typeof parts === 'string') {
    try {
      parts = JSON.parse(parts);
    } catch {
      return 0;
    }
  }
  if (!Array.isArray(parts)) return 0;
  return parts.reduce((sum: number, p) => {
    const v = p && typeof p === 'object' ? Number((p as Record<string, unknown>).total_price) : 0;
    return sum + (Number.isFinite(v) ? v : 0);
  }, 0);
}

export function quotedByStatus(status: unknown, partsDetails: unknown): boolean {
  return status === 'sent' || (status === 'received' && partsTotal(partsDetails) > 0);
}
