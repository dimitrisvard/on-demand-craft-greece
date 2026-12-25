// Quality documents in the quote editor (flag quote.quality_docs, roadmap WP 4.5): which of the documents the owner
// confirmed are on this quote, and what each costs.
//
// Rules
//   - Shown only for a draft that was made with the flag on (pricing.documents). What the customer ticked is on the quote
//     already; staff may take a document off or add one.
//   - The price is the one on the quote, else that of the pricing rule. Without either the box asks for one: no price is
//     made up, and the quote stays open until it has one. 0 is a price: free of charge.
//   - An edit names all documents of the quote (documentsAfter); without a change nothing is sent.
import { Input } from '@/components/ui/input';
import type { QuotePricing } from '@/types/agent';
import { QUALITY_DOC_NAMES, type DocumentEdit, type QualityDoc } from '../../../../workers/shared/src/business/quality-docs';
import { PRICE_MAX } from '../../../../workers/shared/src/business/quote-options';

/** What a person changed, per document. */
export type DocumentsDraft = Partial<Record<QualityDoc, { on?: boolean; price?: string }>>;

interface Item {
  kind: QualityDoc;
  /** On the stored draft. */
  stored: boolean;
  on: boolean;
  /** Price without anything typed. */
  known: number | null;
  rule: number | null;
}

function itemsOf(pricing: QuotePricing | null | undefined, draft: DocumentsDraft): Item[] {
  return (pricing?.documents?.available ?? []).map(({ kind, unit_price: rule }) => {
    const line = pricing?.lines?.find((l) => l.document === kind);
    return { kind, stored: line !== undefined, on: draft[kind]?.on ?? line !== undefined, known: line?.unit_price ?? rule, rule };
  });
}

/** The prices of the documents after the changes (null = still open), and the edit when something changed. */
export function documentsAfter(
  pricing: QuotePricing | null | undefined,
  draft: DocumentsDraft,
  parse: (text: string) => number | null,
): { prices: Array<number | null>; edit: DocumentEdit[] | null; invalid: string | null } {
  let changed = false;
  let invalid: string | null = null;
  const edit: DocumentEdit[] = [];
  const prices: Array<number | null> = [];
  for (const i of itemsOf(pricing, draft)) {
    if (i.on !== i.stored) changed = true;
    if (!i.on) continue;
    const text = draft[i.kind]?.price?.trim() ?? '';
    const typed = text === '' ? null : parse(text);
    if (text !== '' && (typed === null || typed > PRICE_MAX)) invalid ??= `${QUALITY_DOC_NAMES[i.kind]}: enter a price like 40.00`;
    const price = typed ?? i.known;
    if (price !== i.known) changed = true;
    prices.push(price);
    edit.push({ kind: i.kind, unit_price: price === i.rule ? null : price });
  }
  return { prices, edit: changed && !invalid ? edit : null, invalid };
}

export function QuoteDocuments({ pricing, draft, onChange, money }: { pricing: QuotePricing | null | undefined; draft: DocumentsDraft; onChange: (d: DocumentsDraft) => void; money: (n: number | null) => string }) {
  const items = itemsOf(pricing, draft);
  if (items.length === 0) return null;
  const requested = pricing?.documents?.requested ?? [];
  const set = (kind: QualityDoc, patch: { on?: boolean; price?: string }) => onChange({ ...draft, [kind]: { ...draft[kind], ...patch } });
  return (
    <section className="rounded-[10px] border border-mh-rule p-3 sm:p-4" aria-labelledby="quote-documents" data-testid="quote-documents">
      <h3 id="quote-documents" className="m-0 text-[15px] font-bold text-mh-graphite">Quality documents</h3>
      <p className="m-0 mt-1 text-sm text-mh-muted">Each ticked document is a line of the quote with one price for the whole order.</p>
      <ul className="m-0 mt-2 list-none divide-y divide-mh-rule p-0">
        {items.map((i) => (
          <li key={i.kind} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
            <label className="flex min-h-[44px] min-w-0 flex-1 basis-60 items-center gap-3 text-sm text-mh-graphite">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={i.on} onChange={(e) => set(i.kind, { on: e.target.checked })} />
              <span className="min-w-0">
                <span className="font-semibold [overflow-wrap:anywhere]">{QUALITY_DOC_NAMES[i.kind]}</span>
                <span className="block text-xs text-mh-muted">
                  {[requested.includes(i.kind) ? 'asked for by the customer' : 'not asked for', i.rule === null ? 'no pricing rule' : `rule ${money(i.rule)}`].join(' · ')}
                </span>
              </span>
            </label>
            {i.on && (
              <Input
                aria-label={`Price of: ${QUALITY_DOC_NAMES[i.kind]}`}
                className="h-11 w-28 font-mono"
                inputMode="decimal"
                placeholder={i.known === null ? 'price' : i.known.toFixed(2)}
                value={draft[i.kind]?.price ?? ''}
                onChange={(e) => set(i.kind, { price: e.target.value })}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
