import React from 'react';

export interface SpecCell { label: string; value: React.ReactNode }

/**
 * Service specification block (mockup "ServiceCNC"): one title-block row of ruled cells, label above value,
 * framed in graphite. Cells without a value are dropped, so an unconfirmed fact is never rendered.
 * Up to six cells sit in one row on wide screens; they wrap to two or three columns on smaller ones.
 */
export function SpecBlock({ cells, label, className = '' }: { cells: SpecCell[]; label?: string; className?: string }) {
  const shown = cells.filter((c) => c.value !== null && c.value !== undefined && c.value !== '');
  if (!shown.length) return null;
  const lg = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4', 'lg:grid-cols-5', 'lg:grid-cols-6'][Math.min(shown.length, 6)];
  return (
    <dl aria-label={label} className={`grid grid-cols-1 sm:grid-cols-2 ${lg} bg-white border-l-[1.5px] border-t-[1.5px] border-mh-graphite m-0 ${className}`}>
      {shown.map((c, i) => (
        <div key={`${c.label}-${i}`} className="px-4 py-3.5 border-r-[1.5px] border-b-[1.5px] border-mh-graphite min-w-0">
          <dt className="mh-small mh-muted">{c.label}</dt>
          <dd className="m-0 mt-1 font-semibold mh-figures [overflow-wrap:anywhere]">{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}
