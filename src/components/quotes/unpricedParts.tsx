// Parts of a request without a price (QA report of 28 Dec 2026, P1-5): staff see their names before a quote is sent or an
// order is made. It is a warning, not a lock: a part can be free of charge on purpose.

/** Names of the parts whose unit price is missing or 0. */
export function unpricedParts(parts: unknown): string[] {
  if (!Array.isArray(parts)) return [];
  return parts.flatMap((p, i) => (Number(p?.unit_price) > 0 ? [] : [String(p?.product_name || `Part ${i + 1}`)]));
}

export function UnpricedPartsNotice({ names, what }: { names: string[]; what: 'quote' | 'order' }) {
  if (names.length === 0) return null;
  return (
    <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="m-0 font-semibold">
        {names.length === 1 ? '1 part has no price' : `${names.length} parts have no price`}. In this {what} {names.length === 1 ? 'it' : 'they'} will cost EUR 0.00:
      </p>
      <ul className="m-0 mt-1 list-disc pl-5">{names.map((n, i) => <li key={i} className="break-words">{n}</li>)}</ul>
    </div>
  );
}
