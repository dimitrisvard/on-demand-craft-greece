// Reads and the one write of the "Lost reasons" card (roadmap WP 2.3): why quotes were not ordered. Staff row-level
// security decides what is returned; the browser may write only rows with source 'staff'.
import { agentDb, rowsOf } from '@/lib/agentDb';
import { countedOutcomes, type LostReason, type QuoteOutcomeRow } from '../../workers/shared/src/business/quote-outcomes';

const LIST_LIMIT = 50;
const OUTCOME_LIMIT = 1000;
const MONTHS_BACK = 11;

/** A quote that ended without an order. Version 0: a request declined that the quote workflow never sent a quote for. */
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

/** A quote that was e-mailed. */
interface QuoteRow { id: string; rfq_id: string; quote_version: number; status: string; last_event_at: string | null; updated_at: string }
interface RfqRow { id: string; rfq_number: string | null; company_name: string | null; status: string | null; updated_at: string }

const isOver = (q: QuoteRow): boolean => q.status === 'lost' || q.status === 'expired';

/**
 * The list of the card: quotes without a reason first, then newest first. Requests ordered after all are left out.
 * A declined request stands for its newest e-mailed quote, also while the quote Workflow has not noticed the decline yet
 * (it looks at the end of its current wait), so that the reason is stored where the Workflow looks for it.
 */
export function endedQuotes(quotes: readonly QuoteRow[], rfqs: readonly RfqRow[], outcomes: readonly QuoteOutcomeRow[]): EndedQuote[] {
  const known = new Map(countedOutcomes(outcomes).map((o) => [`${o.rfq_id}:${o.quote_version}`, o]));
  const rfqOf = new Map(rfqs.map((r) => [r.id, r]));
  const newest = new Map<string, QuoteRow>();
  for (const q of quotes) if (q.quote_version > (newest.get(q.rfq_id)?.quote_version ?? 0)) newest.set(q.rfq_id, q);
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
    ...quotes.filter((q) => isOver(q) && rfqOf.get(q.rfq_id)?.status !== 'approved').map((q) => item(q.rfq_id, q.quote_version, q.id, q.status, q.last_event_at ?? q.updated_at)),
    ...rfqs.filter((r) => r.status === 'rejected').flatMap((r) => {
      const q = newest.get(r.id);
      if (!q) return [item(r.id, 0, null, 'declined', r.updated_at)];
      return isOver(q) || q.status === 'won' ? [] : [item(r.id, q.quote_version, q.id, 'declined', r.updated_at)];
    }),
  ].sort((a, b) => Number(a.known !== null) - Number(b.known !== null) || Date.parse(b.ended_at) - Date.parse(a.ended_at));
}

const RFQ_COLUMNS = 'id, rfq_number, company_name, status, updated_at';
const QUOTE_COLUMNS = 'id, rfq_id, quote_version, status, last_event_at, updated_at';
const OUTCOME_COLUMNS = 'rfq_id, quote_version, reason, source, ended_at, created_at';

/** Quotes the customer received; one that nobody approved in time is 'expired' as well, but was never sent. */
const sentQuotes = () => agentDb.from('quote_workflows').select(QUOTE_COLUMNS).not('sent_at', 'is', null);

export async function loadLostReasons(now = new Date()): Promise<{ outcomes: QuoteOutcomeRow[]; ended: EndedQuote[] }> {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - MONTHS_BACK, 1)).toISOString();
  const [outcomes, over, declined] = await Promise.all([
    agentDb.from('quote_outcomes').select(OUTCOME_COLUMNS).gte('created_at', since).order('created_at', { ascending: false }).limit(OUTCOME_LIMIT).then((a) => rowsOf<QuoteOutcomeRow>(a)),
    sentQuotes().in('status', ['lost', 'expired']).gte('updated_at', since).order('updated_at', { ascending: false }).limit(LIST_LIMIT).then((a) => rowsOf<QuoteRow>(a)),
    agentDb.from('rfqs').select(RFQ_COLUMNS).eq('status', 'rejected').gte('updated_at', since).order('updated_at', { ascending: false }).limit(LIST_LIMIT).then((a) => rowsOf<RfqRow>(a)),
  ]);
  const have = new Set(declined.map((r) => r.id));
  const missing = [...new Set(over.map((q) => q.rfq_id))].filter((id) => !have.has(id));
  const [named, theirs] = await Promise.all([
    missing.length ? agentDb.from('rfqs').select(RFQ_COLUMNS).in('id', missing).then((a) => rowsOf<RfqRow>(a)) : [],
    have.size ? sentQuotes().in('rfq_id', [...have]).then((a) => rowsOf<QuoteRow>(a)) : [],
  ]);
  const quotes = [...new Map([...over, ...theirs].map((q) => [q.id, q])).values()];
  // a reason given lately for a quote that ended before the period belongs to a month that is not shown
  const inPeriod = outcomes.filter((o) => Date.parse(o.ended_at ?? o.created_at) >= Date.parse(since));
  return { outcomes: inPeriod, ended: endedQuotes(quotes, [...declined, ...named], outcomes) };
}

/** Records what the team knows; it counts before the customer's own answer and can be changed later. */
export async function saveLostReason(quote: Pick<EndedQuote, 'rfq_id' | 'quote_version' | 'quote_workflow_id' | 'ended_at' | 'known'>, reason: LostReason): Promise<void> {
  const row = { rfq_id: quote.rfq_id, quote_version: quote.quote_version, quote_workflow_id: quote.quote_workflow_id, reason, source: 'staff', ended_at: quote.known?.ended_at ?? quote.ended_at };
  const { error } = await agentDb.from('quote_outcomes').upsert(row, { onConflict: 'rfq_id,quote_version,source' });
  if (error) throw error;
}
