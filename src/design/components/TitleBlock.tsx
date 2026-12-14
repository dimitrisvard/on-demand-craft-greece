import React from 'react';

export interface TitleCell { label: string; value: React.ReactNode }

/**
 * The title block as a facts strip: label in small uppercase (muted), value in bold navy, hairline dividers.
 * Two columns on phones and tablets; on desktops one row (all cells), or `columns` per row when given.
 * Cells with an empty value are dropped (unconfirmed facts are never shown).
 */
export function TitleBlock({ cells, columns, className = '' }: { cells: TitleCell[]; columns?: 2 | 3; className?: string }) {
  const shown = cells.filter((c) => c.value !== null && c.value !== undefined && c.value !== '');
  if (!shown.length) return null;
  const n = columns ?? Math.min(shown.length, 6);
  return (
    <dl className={`mh-facts ${className}`} style={{ ['--mh-facts-n' as string]: n }}>
      {shown.map((c) => (
        <div key={c.label}>
          <dt>{c.label}</dt>
          <dd className="mh-figures">{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}
