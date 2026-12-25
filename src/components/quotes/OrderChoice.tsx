// "Create Order" on the request page for a quote with choices (roadmap WP 2.4): what the customer named, for example by
// e-mail. The options and prices come from the server (my_quote_offer); only quantity and speed go back.
import { fetchQuoteOffer } from '@/components/customer-portal/portalApi';
import { pickedLines, quoteTotals, withPicks, type Picks, type PortalRfq, type QuoteOffer } from '@/components/customer-portal/portalQuote';
import type { QuoteChoice } from '../../../workers/shared/src/business/quote-options';

/** The offer when it has something to choose, else null. */
export async function offerWithChoices(rfqId: string): Promise<QuoteOffer | null> {
  const offer = await fetchQuoteOffer(rfqId);
  return offer?.options ? offer : null;
}

/** What to send: null when nothing was picked (the server then orders what was requested). */
export function choiceOf(offer: QuoteOffer | null | undefined, picks: Picks): QuoteChoice | null {
  return offer?.options && Object.keys(picks).length > 0 ? { quote_version: offer.quote_version, lines: pickedLines(offer.options, picks) } : null;
}

/** Net total of the picks, null without choices. */
export function choiceNet(rfq: PortalRfq, offer: QuoteOffer | null | undefined, picks: Picks): number | null {
  return offer?.options ? quoteTotals(withPicks(rfq, offer.options, picks).rfq).net : null;
}

export interface OrderChoiceProps {
  rfq: PortalRfq;
  offer: QuoteOffer;
  picks: Picks;
  onPick: (lineNo: number, pick: Picks[number]) => void;
  money: (n: number) => string;
}

export function OrderChoice({ rfq, offer, picks, onPick, money }: OrderChoiceProps) {
  const options = offer.options;
  if (!options) return null;
  const picked = pickedLines(options, picks);
  const parts = Array.isArray(rfq.parts_details) ? rfq.parts_details : [];
  return (
    <div className="grid gap-3" data-testid="order-choice">
      <p className="m-0 text-sm text-mh-muted">This quote has choices. Set what the customer named; without an answer it is ordered as requested.</p>
      {options.lines.filter((l) => l.options.length > 1).map((l) => {
        const now = picked.find((p) => p.line_no === l.line_no);
        return (
          <label key={l.line_no} className="grid gap-1 text-sm">
            <span className="break-words font-semibold text-mh-graphite">Line {l.line_no}: {parts.find((p) => p.id === l.part_id)?.product_name || '-'}</span>
            <select
              className="h-10 w-full rounded-lg border border-mh-rule bg-white px-3 text-sm"
              value={now ? `${now.qty}:${now.speed}` : ''}
              onChange={(e) => {
                const o = l.options.find((x) => `${x.qty}:${x.speed}` === e.target.value);
                if (o) onPick(l.line_no, { qty: o.qty, speed: o.speed });
              }}
            >
              {l.options.map((o) => (
                <option key={`${o.qty}:${o.speed}`} value={`${o.qty}:${o.speed}`}>
                  {o.qty} pcs, {o.speed} ({o.days} working days), {money(o.unit_price)} each
                </option>
              ))}
            </select>
          </label>
        );
      })}
      <p className="m-0 text-sm">Net total: <span className="font-mono font-semibold">{money(choiceNet(rfq, offer, picks) ?? 0)}</span></p>
    </div>
  );
}
