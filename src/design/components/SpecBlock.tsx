import React from 'react';

export interface SpecCell { label: string; value: React.ReactNode }

/**
 * Service specification block (mockup "ServiceCNC"): one white card of cells with hairline dividers, label
 * (small uppercase, muted) above value (bold navy). Cells without a value are dropped, so an unconfirmed fact
 * is never rendered. Up to six cells sit in one row on wide screens; they wrap to two columns on smaller ones.
 */
export function SpecBlock({ cells, label, className = '' }: { cells: SpecCell[]; label?: string; className?: string }) {
  const shown = cells.filter((c) => c.value !== null && c.value !== undefined && c.value !== '');
  if (!shown.length) return null;
  const lg = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4', 'lg:grid-cols-5', 'lg:grid-cols-6'][Math.min(shown.length, 6)];
  return (
    <dl aria-label={label} className={`mh-spec-cells grid-cols-1 sm:grid-cols-2 ${lg} ${className}`}>
      {shown.map((c, i) => (
        <div key={`${c.label}-${i}`}>
          <dt>{c.label}</dt>
          <dd className="mh-figures">{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}
