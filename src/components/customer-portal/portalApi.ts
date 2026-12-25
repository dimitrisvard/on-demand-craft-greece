// Server calls of the customer portal (rebuild Phase 5). Accepting and declining are decided on the server
// (quote_accept, quote_decline); the offer's dates come from my_quote_offer. The browser never writes a request's
// status or prices, nor inserts orders. A choice (roadmap WP 2.4) is quantities and speeds; the server knows their prices.
import { supabase } from '@/integrations/supabase/client';
import type { QuoteChoice } from '../../../workers/shared/src/business/quote-options';
import type { QuoteOffer } from './portalQuote';

type RpcClient = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
const client = supabase as unknown as RpcClient;

function isOffer(v: unknown): v is QuoteOffer {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.valid_until === 'string' && typeof o.offer_date === 'string';
}

/** The e-mailed offer of a request, or null when there is none. Throws when it could not be read. */
export async function readQuoteOffer(rfqId: string): Promise<QuoteOffer | null> {
  const { data, error } = await client.rpc('my_quote_offer', { p_rfq_id: rfqId });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return isOffer(row) ? { ...row, pdf_emailed: row.pdf_emailed === true } : null;
}

/** The same for a page that only shows the offer: null also when it could not be read. */
export async function fetchQuoteOffer(rfqId: string): Promise<QuoteOffer | null> {
  try {
    return await readQuoteOffer(rfqId);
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

export async function acceptQuote(rfqId: string, choice?: QuoteChoice): Promise<{ orderId: string | null; poNumber: string | null }> {
  const { data, error } = await client.rpc('quote_accept', { p_rfq_id: rfqId, ...(choice ? { p_choice: choice } : {}) });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  return { orderId: typeof row?.order_id === 'string' ? row.order_id : null, poNumber: typeof row?.po_number === 'string' ? row.po_number : null };
}

export async function declineQuote(rfqId: string): Promise<void> {
  const { error } = await client.rpc('quote_decline', { p_rfq_id: rfqId });
  if (error) throw new Error(error.message);
}
