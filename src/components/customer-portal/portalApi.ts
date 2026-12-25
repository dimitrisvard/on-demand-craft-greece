// Server calls of the customer portal (rebuild Phase 5). Accepting and declining are decided on the server
// (quote_accept, quote_decline); the offer's dates come from my_quote_offer. The browser never writes a request's
// status or prices, nor inserts orders.
import { supabase } from '@/integrations/supabase/client';
import type { AcceptDetails } from './acceptDetails';
import type { QuoteOffer } from './portalQuote';

type RpcClient = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
const client = supabase as unknown as RpcClient;

function isOffer(v: unknown): v is QuoteOffer {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.valid_until === 'string' && typeof o.offer_date === 'string';
}

/** The e-mailed offer of a request, or null (none, or the function is not available on this backend). */
export async function fetchQuoteOffer(rfqId: string): Promise<QuoteOffer | null> {
  try {
    const { data, error } = await client.rpc('my_quote_offer', { p_rfq_id: rfqId });
    if (error) return null;
    const row = Array.isArray(data) ? data[0] : data;
    return isOffer(row) ? { ...row, pdf_emailed: row.pdf_emailed === true } : null;
  } catch {
    return null;
  }
}

/** Offers of several requests (at most `limit` calls), by request id. */
export async function fetchQuoteOffers(rfqIds: string[], limit = 20): Promise<Record<string, QuoteOffer>> {
  const ids = rfqIds.slice(0, limit);
  const rows = await Promise.all(ids.map(async (id) => [id, await fetchQuoteOffer(id)] as const));
  const out: Record<string, QuoteOffer> = {};
  for (const [id, offer] of rows) if (offer) out[id] = offer;
  return out;
}

/** details: only while quote.no_account is on (roadmap WP 2.1). */
export async function acceptQuote(rfqId: string, details?: AcceptDetails): Promise<{ orderId: string | null; poNumber: string | null }> {
  const { data, error } = await client.rpc('quote_accept', { p_rfq_id: rfqId, ...(details ? { p_details: details } : {}) });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  return { orderId: typeof row?.order_id === 'string' ? row.order_id : null, poNumber: typeof row?.po_number === 'string' ? row.po_number : null };
}

/** The customer record of a request as the customer may read it, or null. */
export async function fetchOwnCustomer(customerId: unknown): Promise<Record<string, unknown> | null> {
  if (typeof customerId !== 'string') return null;
  const { data } = await supabase.from('customers').select('*').eq('id', customerId).maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

export async function declineQuote(rfqId: string): Promise<void> {
  const { error } = await client.rpc('quote_decline', { p_rfq_id: rfqId });
  if (error) throw new Error(error.message);
}
