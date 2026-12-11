import React from 'react';

export interface TitleCell { label: string; value: React.ReactNode }

/**
 * The drawing title block: ruled cells, label above value, framed in graphite. Cells with an empty value
 * are dropped (unconfirmed facts are never shown).
 */
export function TitleBlock({ cells, columns = 3, className = '' }: { cells: TitleCell[]; columns?: 2 | 3; className?: string }) {
  const shown = cells.filter((c) => c.value !== null && c.value !== undefined && c.value !== '');
  if (!shown.length) return null;
  const cols = columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';
  return (
    <dl className={`grid grid-cols-1 ${cols} bg-white border-l-[1.5px] border-t-[1.5px] border-mh-graphite m-0 ${className}`}>
      {shown.map((c) => (
        <div key={c.label} className="px-[18px] py-4 border-r-[1.5px] border-b-[1.5px] border-mh-graphite">
          <dt className="mh-small mh-muted">{c.label}</dt>
          <dd className="m-0 mt-1 font-semibold mh-figures">{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}
