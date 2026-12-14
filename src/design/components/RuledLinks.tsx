import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';

export interface RuledLink { to: string; label: string; meta?: string; action?: string }

/**
 * Lists of links (guides, industries, related pages). One column: rows in one white card, with an optional
 * meta line and action label. Two or four columns: a grid of white link cards with a chevron.
 */
export function RuledLinks({ items, columns = 1 }: { items: RuledLink[]; columns?: 1 | 2 | 4 }) {
  if (columns === 1) {
    return (
      <ul className="mh-card list-none m-0 p-0 overflow-hidden divide-y divide-mh-rule">
        {items.map((it, i) => (
          <li key={`${it.to}-${i}`}>
            <Link to={it.to} className="group flex items-center justify-between gap-6 px-5 py-4 min-h-[56px] no-underline text-mh-graphite transition-colors duration-200 hover:bg-mh-paper">
              <span className={it.action ? 'font-bold text-[17px] leading-snug group-hover:text-mh-teal' : 'font-semibold text-[16px] group-hover:text-mh-teal'}>{it.label}</span>
              <span className="flex items-center gap-6 shrink-0">
                {it.meta && <span className="mh-small mh-muted hidden sm:inline">{it.meta}</span>}
                {it.action
                  ? <span className="mh-link inline-flex items-center gap-1.5 text-[15px]">{it.action}<ArrowRight className="w-4 h-4" aria-hidden="true" /></span>
                  : <ChevronRight className="w-[17px] h-[17px] text-mh-muted group-hover:text-mh-teal" aria-hidden="true" />}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }
  const grid = columns === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2';
  return (
    <ul className={`grid gap-3 ${grid} list-none m-0 p-0`}>
      {items.map((it, i) => (
        <li key={`${it.to}-${i}`} className="min-w-0">
          <Link to={it.to} className="group flex h-full items-center justify-between gap-3 rounded-[var(--mh-radius)] border border-mh-rule bg-white px-[18px] py-4 min-h-[56px] no-underline font-semibold text-[16px] leading-snug text-mh-graphite transition-colors duration-200 hover:border-mh-teal hover:text-mh-teal">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {it.label}
              {it.meta && <span className="block mt-0.5 mh-small font-normal mh-muted">{it.meta}</span>}
            </span>
            <span className="flex items-center gap-3 shrink-0">
              {it.action && <span className="mh-link text-[15px]">{it.action}</span>}
              <ChevronRight className="w-[17px] h-[17px] text-mh-muted group-hover:text-mh-teal" aria-hidden="true" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
