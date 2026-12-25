// "Create Order" for a quote with choices (roadmap WP 2.4): what the customer named, for example by e-mail. The options and
// prices come from the server (my_quote_offer); only quantity and speed go back.
//
// Rules
//   - Staff create the order of a request only through createOrder() (order_create_from_rfq), never by inserting rows.
//   - An offer that could not be read is not an offer without choices: no order is made until it was read.
//   - The request list has no picker: for a quote with choices it opens the dialog of the request page (CREATE_ORDER_PARAM).
import { supabase } from '@/integrations/supabase/client';
import { readQuoteOffer } from '@/components/customer-portal/portalApi';
import { pickedLines, quoteTotals, withPicks, type Picks, type PortalRfq, type QuoteOffer } from '@/components/customer-portal/portalQuote';
import type { QuoteChoice } from '../../../workers/shared/src/business/quote-options';
import { Button } from '@/components/ui/button';

/** /dashboard/requests/<id>?create-order=1 opens the "Create Order" dialog. */
export const CREATE_ORDER_PARAM = 'create-order';

/** The offer when it has something to choose, else null. Throws when it could not be read. */
export async function offerWithChoices(rfqId: string): Promise<QuoteOffer | null> {
  const offer = await readQuoteOffer(rfqId);
  return offer?.options ? offer : null;
}

export interface CreatedOrder {
  orderId: string;
  poNumber: string | null;
  /** false: the request already had this order. */
  created: boolean;
}

/** Decided on the server: one order per request, PO number, items, total, delivery date, request approved. */
export async function createOrder(rfqId: string, choice: QuoteChoice | null): Promise<CreatedOrder> {
  const { data, error } = await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> })
    .rpc('order_create_from_rfq', { p_rfq_id: rfqId, ...(choice ? { p_choice: choice } : {}) });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (typeof row?.order_id !== 'string') throw new Error('The order could not be created.');
  return { orderId: row.order_id, poNumber: typeof row.po_number === 'string' ? row.po_number : null, created: row.created !== false };
}

/** An order from the request list: 'choose' when the quote has choices, and then nothing was written. */
export async function orderFromList(rfqId: string): Promise<CreatedOrder | 'choose'> {
  const offer = await offerWithChoices(rfqId).catch(() => {
    throw new Error('The quote of this request could not be read, so no order was created. Please try again.');
  });
  return offer ? 'choose' : createOrder(rfqId, null);
}

/** What to send: null when nothing was picked (the server then orders what was requested). */
export function choiceOf(offer: QuoteOffer | null | undefined, picks: Picks): QuoteChoice | null {
  return offer?.options && Object.keys(picks).length > 0 ? { quote_version: offer.quote_version, lines: pickedLines(offer.options, picks) } : null;
}

/** Net total of the picks, null without choices. */
export function choiceNet(rfq: PortalRfq, offer: QuoteOffer | null | undefined, picks: Picks): number | null {
  return offer?.options ? quoteTotals(withPicks(rfq, offer.options, picks).rfq).net : null;
}

/** In place of the picker when the offer could not be read. */
export function OrderChoiceError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3" role="alert">
      <p className="m-0 text-sm text-mh-graphite">The quote of this request could not be read, so it is not known whether it has choices. No order can be created yet.</p>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>Try again</Button>
    </div>
  );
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
