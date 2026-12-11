import React from 'react';
import { Link } from 'react-router-dom';

export interface RuledLink { to: string; label: string; meta?: string; action?: string }

/** Ruled rows of links (guides, industries). Columns > 1 splits into a ruled grid. */
export function RuledLinks({ items, columns = 1 }: { items: RuledLink[]; columns?: 1 | 2 }) {
  return (
    <ul className={`list-none m-0 p-0 grid ${columns === 2 ? 'sm:grid-cols-2 gap-x-10' : ''}`}>
      {items.map((it, i) => (
        <li key={`${it.to}-${i}`} className={`border-b border-mh-rule ${i < columns ? 'border-t-[1.5px] border-t-mh-graphite' : ''} ${i === 1 && columns === 2 ? 'max-sm:border-t-0' : ''}`}>
          <Link to={it.to} className="flex items-center justify-between gap-6 py-4 no-underline text-mh-graphite group">
            <span className={it.action ? 'font-semibold text-[18px] group-hover:text-mh-teal' : 'text-[16px] group-hover:text-mh-teal'}>{it.label}</span>
            {(it.meta || it.action) && (
              <span className="flex items-center gap-6 shrink-0">
                {it.meta && <span className="mh-small mh-muted hidden sm:inline">{it.meta}</span>}
                {it.action && <span className="mh-link text-[16px]">{it.action}</span>}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
