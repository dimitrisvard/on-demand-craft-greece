import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export interface Crumb { label: string; to?: string }

/** Breadcrumb trail, muted with chevrons: ordered list, the last item is the current page (aria-current, not a link). */
export function Breadcrumbs({ items, label, className = '' }: { items: Crumb[]; label: string; className?: string }) {
  if (items.length < 2) return null;
  return (
    <nav aria-label={label} className={`mh-small text-mh-muted ${className}`}>
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 list-none m-0 p-0">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`} className="inline-flex items-center gap-1.5 min-w-0">
              {last || !c.to
                ? <span aria-current={last ? 'page' : undefined} className="font-semibold text-mh-graphite [overflow-wrap:anywhere]">{c.label}</span>
                : <Link to={c.to} className="text-mh-muted no-underline transition-colors duration-200 hover:text-mh-teal hover:underline underline-offset-4">{c.label}</Link>}
              {!last && <ChevronRight aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-[#64748B]" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
