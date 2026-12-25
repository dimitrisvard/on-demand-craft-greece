// Choices of a quote in the approval editor (roadmap WP 2.4): per line the requested quantity and up to two more, each with a
// standard price and, where wanted, an express price. A line can opt out.
//
// Rules
//   - The form holds text; choiceEdit() turns it into the edit of the decision, only for a line that was changed.
//   - What is shown and refused comes from the functions microns-ops uses (shared/src/business/quote-options.ts), applied to
//     the line as it will be. An empty price keeps the proposed one, which stands in the field as a hint.
//   - A suggested quantity without a price is not on offer: it is sent only when somebody types a price for it.
//   - Cost and margin stand here for staff only; nothing of them is on the PDF, in the mail or in the portal.
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { QuotePricingLine } from '@/types/agent';
import { marginOf, percentText } from '../../../../workers/shared/src/business/partner-cost';
import { cheaperOnly, editedOptions, expressPrice, isSuggestion, lineQuantities, MAX_BREAKS, optionProblem, QTY_MAX, STANDARD_WORKING_DAYS, type LineOptionsEdit } from '../../../../workers/shared/src/business/quote-options';

export interface ChoiceDraft {
  offered: boolean;
  breaks: Array<{ qty: string; price: string; express: string }>;
  express: { offered: boolean; days: string; own: string };
}

const text = (n: number | null | undefined) => (typeof n === 'number' ? n.toFixed(2) : '');

/** The form as the stored draft fills it: typed prices as text, proposed ones as hints only. */
export function choiceDraft(line: QuotePricingLine): ChoiceDraft | null {
  const o = line.options;
  if (!o) return null;
  const typed = (qty: number | undefined) => text(o.express.typed.find((t) => t.qty === qty)?.unit_price);
  return {
    offered: o.offered,
    breaks: o.breaks.map((b) => ({ qty: String(b.qty), price: b.typed ? text(b.unit_price) : '', express: typed(b.qty) })),
    express: { offered: o.express.offered, days: o.express.days === null ? '' : String(o.express.days), own: typed(line.qty) },
  };
}

/** A suggested quantity nobody gave a price. */
const untouched = (line: QuotePricingLine, b: ChoiceDraft['breaks'][number]) => b.price.trim() === '' && b.express.trim() === '' && isSuggestion(line.options!, wholeNumber(b.qty, QTY_MAX));

const wholeNumber = (t: string, max: number) => (/^\d+$/.test(t.trim()) && Number(t) > 0 && Number(t) <= max ? Number(t) : null);

export type ParsePrice = (text: string) => number | null;

/** The edit a form means; edit null = nothing changed. */
export function choiceEdit(line: QuotePricingLine, draft: ChoiceDraft | undefined, parsePrice: ParsePrice): { edit: LineOptionsEdit | null; invalid: string | null } {
  const stored = choiceDraft(line);
  if (!draft || !stored || JSON.stringify(draft) === JSON.stringify(stored)) return { edit: null, invalid: null };
  const refuse = (why: string) => ({ edit: null, invalid: `Line ${line.line_no}: ${why}` });
  const prices: LineOptionsEdit['express']['prices'] = [];
  const breaks: LineOptionsEdit['breaks'] = [];
  const fast = (qty: number, t: string): boolean => {
    if (t.trim() === '') return true;
    const p = parsePrice(t);
    if (p === null || p <= 0) return false;
    prices.push({ qty, unit_price: p });
    return true;
  };
  if (!fast(line.qty ?? 0, draft.express.own)) return refuse('enter an express price like 12.50');
  for (const b of draft.breaks) {
    const qty = wholeNumber(b.qty, QTY_MAX);
    if (qty === null) return refuse('enter a whole number of pieces');
    if (untouched(line, b)) continue;
    const price = b.price.trim() === '' ? null : parsePrice(b.price);
    if (b.price.trim() !== '' && (price === null || price <= 0)) return refuse(`enter a price for ${qty} pieces like 12.50`);
    breaks.push({ qty, unit_price: price });
    if (!fast(qty, b.express)) return refuse('enter an express price like 12.50');
  }
  const days = draft.express.days.trim() === '' ? null : wholeNumber(draft.express.days, 365);
  if (draft.express.days.trim() !== '' && days === null) return refuse('enter the working days of express delivery as a whole number');
  return { edit: { line_no: line.line_no, offered: draft.offered, breaks, express: { offered: draft.express.offered, days, prices } }, invalid: null };
}

/** The line as microns-ops will price it with this standard price and edit. */
export function lineAfter(line: QuotePricingLine, price: number | null, edit: LineOptionsEdit | null): QuotePricingLine {
  const o = line.options;
  if (!o) return line;
  return { ...line, unit_price: price, options: edit ? editedOptions(o, edit) : o.edited ? o : { ...o, breaks: cheaperOnly(price, o.breaks) } };
}

/** Why the choices of a line stop the approval, or null. */
export function choiceProblem(after: QuotePricingLine): string | null {
  const why = after.unit_price === null ? null : optionProblem(after);
  return why ? `Line ${after.line_no}: ${why}` : null;
}

export interface QuoteChoicesProps {
  lines: readonly QuotePricingLine[];
  /** The lines as they will be (lineAfter), by line number. */
  after: Readonly<Record<number, QuotePricingLine>>;
  drafts: Readonly<Record<number, ChoiceDraft>>;
  onChange: (lineNo: number, draft: ChoiceDraft) => void;
  money: (n: number | null | undefined) => string;
}

export function QuoteChoices({ lines, after, drafts, onChange, money }: QuoteChoicesProps) {
  const open = lines.filter((l) => l.options);
  if (open.length === 0) return null;
  return (
    <section className="space-y-3" aria-labelledby="quote-choices-title" data-testid="quote-choices-editor">
      <div>
        <h3 id="quote-choices-title" className="m-0 text-sm font-semibold text-mh-graphite">Choices for the customer</h3>
        <p className="m-0 text-sm text-mh-muted">
          The customer can pick one quantity and speed per part in the portal. The first row is what was requested. Shipping is the same for every choice, and the minimum order value counts for the chosen total. The PDF lists all choices, and the e-mail gets one sentence about them.
        </p>
      </div>
      {open.map((line) => {
        const draft = drafts[line.line_no] ?? (choiceDraft(line) as ChoiceDraft);
        const set = (patch: Partial<ChoiceDraft>) => onChange(line.line_no, { ...draft, ...patch });
        const setBreak = (i: number, patch: Partial<ChoiceDraft['breaks'][number]>) => set({ breaks: draft.breaks.map((b, k) => (k === i ? { ...b, ...patch } : b)) });
        const now = after[line.line_no] ?? line;
        const priceAt = (qty: number | null) => lineQuantities(now).find((q) => q.qty === qty)?.unit_price ?? null;
        const e = now.options!.express;
        const row = (key: string, qty: number | null, own: boolean, i: number) => {
          const price = priceAt(qty);
          const cost = own ? line.partner_cost : line.options!.breaks.find((b) => b.qty === qty)?.partner_cost;
          const fast = qty === null ? null : expressPrice(e, qty, price);
          const pieces = own ? `${line.qty ?? '-'} pieces` : `quantity ${i + 2}`;
          return (
            <div key={key} className="grid grid-cols-2 items-start gap-2 border-t border-mh-rule py-2 sm:grid-cols-[7rem_9rem_9rem_1fr]" data-testid={`choice-row-${line.line_no}-${own ? 0 : i + 1}`}>
              <div>
                <span className="text-xs text-mh-muted">Pieces</span>
                {own ? <div className="flex h-10 items-center font-mono">{line.qty ?? '-'}</div> : <Input aria-label={`Line ${line.line_no}, ${pieces}`} className="font-mono" inputMode="numeric" value={draft.breaks[i].qty} onChange={(ev) => setBreak(i, { qty: ev.target.value })} />}
              </div>
              <div>
                <span className="text-xs text-mh-muted">Standard, each</span>
                {own ? <div className="flex h-10 items-center font-mono">{money(price)}</div> : <Input aria-label={`Line ${line.line_no}, standard price of ${pieces}`} className="font-mono" inputMode="decimal" placeholder={text(price) || 'price'} value={draft.breaks[i].price} onChange={(ev) => setBreak(i, { price: ev.target.value })} />}
              </div>
              <div>
                <span className="text-xs text-mh-muted">Express, each</span>
                <Input
                  aria-label={`Line ${line.line_no}, express price of ${pieces}`}
                  className="font-mono"
                  inputMode="decimal"
                  disabled={!draft.express.offered}
                  placeholder={text(fast) || (draft.express.offered ? 'none' : '-')}
                  value={own ? draft.express.own : draft.breaks[i].express}
                  onChange={(ev) => (own ? set({ express: { ...draft.express, own: ev.target.value } }) : setBreak(i, { express: ev.target.value }))}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mh-muted sm:pt-5">
                {price !== null && qty !== null && <span className="font-mono">{money(price * qty)}{draft.express.offered && fast !== null ? ` / ${money(fast * qty)}` : ''}</span>}
                {cost && <span>cost {money(cost.unit_cost)}{price !== null && `, margin ${percentText(marginOf(price, cost.unit_cost) ?? 0)}`}</span>}
                {!own && untouched(line, draft.breaks[i]) && <span>Suggested. Not on offer without a price.</span>}
                {!own && <Button type="button" size="sm" variant="outline" onClick={() => set({ breaks: draft.breaks.filter((_, k) => k !== i) })} aria-label={`Line ${line.line_no}, remove ${pieces}`}>Remove</Button>}
              </div>
            </div>
          );
        };
        return (
          <div key={line.line_no} className="rounded-[10px] border border-mh-rule p-3 text-sm" data-testid={`choices-${line.line_no}`}>
            <label className="flex min-h-[32px] items-center gap-2 font-semibold text-mh-graphite">
              <input type="checkbox" className="h-4 w-4 accent-mh-teal" checked={draft.offered} onChange={(ev) => set({ offered: ev.target.checked })} />
              <span className="min-w-0 break-words">Line {line.line_no}: {line.product_name || '-'}</span>
            </label>
            {draft.offered && (
              <>
                {row('own', line.qty ?? null, true, -1)}
                {draft.breaks.map((b, i) => row(String(i), wholeNumber(b.qty, QTY_MAX), false, i))}
                <div className="flex flex-wrap items-center gap-3 border-t border-mh-rule pt-2">
                  {draft.breaks.length < MAX_BREAKS && <Button type="button" size="sm" variant="outline" onClick={() => set({ breaks: [...draft.breaks, { qty: '', price: '', express: '' }] })}>Add a quantity</Button>}
                  <label className="flex min-h-[32px] items-center gap-2">
                    <input type="checkbox" className="h-4 w-4 accent-mh-teal" checked={draft.express.offered} onChange={(ev) => set({ express: { ...draft.express, offered: ev.target.checked } })} />
                    Express delivery
                  </label>
                  {draft.express.offered && (
                    <label className="flex items-center gap-2">
                      <Input aria-label={`Line ${line.line_no}, working days of express delivery`} className="w-20 font-mono" inputMode="numeric" placeholder="days" value={draft.express.days} onChange={(ev) => set({ express: { ...draft.express, days: ev.target.value } })} />
                      <span className="text-mh-muted">working days (standard: {STANDARD_WORKING_DAYS})</span>
                    </label>
                  )}
                </div>
                {draft.express.offered && e.days === null && <p className="m-0 mt-1 text-xs text-mh-muted">Without working days, express is not on offer.</p>}
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
