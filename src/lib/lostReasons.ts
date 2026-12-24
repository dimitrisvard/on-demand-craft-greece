// Reads and the one write of the "Lost reasons" card (roadmap WP 2.3): why quotes were not ordered. Staff row-level
// security decides what is returned; the browser may write only rows with source 'staff'.
import { agentDb, rowsOf } from '@/lib/agentDb';
import { countedOutcomes, type LostReason, type QuoteOutcomeRow } from '../../workers/shared/src/business/quote-outcomes';

const LIST_LIMIT = 50;
const OUTCOME_LIMIT = 1000;
const MONTHS_BACK = 11;

/** A quote that ended without an order. Version 0: a request declined without a quote of the quote workflow. */
export interface EndedQuote {
  rfq_id: string;
  quote_version: number;
  quote_workflow_id: string | null;
  rfq_number: string | null;
  company_name: string | null;
  status: string;
  ended_at: string;
  /** The reason that counts, when one is known. */
  known: QuoteOutcomeRow | null;
}

interface QuoteRow { id: string; rfq_id: string; quote_version: number; status: string; updated_at: string }
interface RfqRow { id: string; rfq_number: string | null; company_name: string | null; status: string | null; updated_at: string }

/** The list of the card: quotes without a reason first, then newest first. Requests ordered after all are left out. */
export function endedQuotes(quotes: readonly QuoteRow[], rfqs: readonly RfqRow[], outcomes: readonly QuoteOutcomeRow[]): EndedQuote[] {
  const known = new Map(countedOutcomes(outcomes).map((o) => [`${o.rfq_id}:${o.quote_version}`, o]));
  const rfqOf = new Map(rfqs.map((r) => [r.id, r]));
  const quoted = new Set(quotes.map((q) => q.rfq_id));
  const item = (rfq_id: string, version: number, id: string | null, status: string, ended_at: string): EndedQuote => ({
    rfq_id,
    quote_version: version,
    quote_workflow_id: id,
    rfq_number: rfqOf.get(rfq_id)?.rfq_number ?? null,
    company_name: rfqOf.get(rfq_id)?.company_name ?? null,
    status,
    ended_at,
    known: known.get(`${rfq_id}:${version}`) ?? null,
  });
  return [
    ...quotes.filter((q) => rfqOf.get(q.rfq_id)?.status !== 'approved').map((q) => item(q.rfq_id, q.quote_version, q.id, q.status, q.updated_at)),
    ...rfqs.filter((r) => r.status === 'rejected' && !quoted.has(r.id)).map((r) => item(r.id, 0, null, 'declined', r.updated_at)),
  ].sort((a, b) => Number(a.known !== null) - Number(b.known !== null) || Date.parse(b.ended_at) - Date.parse(a.ended_at));
}

const RFQ_COLUMNS = 'id, rfq_number, company_name, status, updated_at';

export async function loadLostReasons(now = new Date()): Promise<{ outcomes: QuoteOutcomeRow[]; ended: EndedQuote[] }> {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - MONTHS_BACK, 1)).toISOString();
  const [outcomes, quotes, declined] = await Promise.all([
    agentDb.from('quote_outcomes').select('rfq_id, quote_version, reason, source, created_at').gte('created_at', since).order('created_at', { ascending: false }).limit(OUTCOME_LIMIT).then((a) => rowsOf<QuoteOutcomeRow>(a)),
    agentDb.from('quote_workflows').select('id, rfq_id, quote_version, status, updated_at').in('status', ['lost', 'expired']).gte('updated_at', since).order('updated_at', { ascending: false }).limit(LIST_LIMIT).then((a) => rowsOf<QuoteRow>(a)),
    agentDb.from('rfqs').select(RFQ_COLUMNS).eq('status', 'rejected').gte('updated_at', since).order('updated_at', { ascending: false }).limit(LIST_LIMIT).then((a) => rowsOf<RfqRow>(a)),
  ]);
  const have = new Set(declined.map((r) => r.id));
  const missing = [...new Set(quotes.map((q) => q.rfq_id))].filter((id) => !have.has(id));
  const named = missing.length ? rowsOf<RfqRow>(await agentDb.from('rfqs').select(RFQ_COLUMNS).in('id', missing)) : [];
  return { outcomes, ended: endedQuotes(quotes, [...declined, ...named], outcomes) };
}

/** Records what the team knows; it counts before the customer's own answer and can be changed later. */
export async function saveLostReason(quote: Pick<EndedQuote, 'rfq_id' | 'quote_version' | 'quote_workflow_id'>, reason: LostReason): Promise<void> {
  const { error } = await agentDb
    .from('quote_outcomes')
    .upsert({ rfq_id: quote.rfq_id, quote_version: quote.quote_version, quote_workflow_id: quote.quote_workflow_id, reason, source: 'staff' }, { onConflict: 'rfq_id,quote_version,source' });
  if (error) throw error;
}
