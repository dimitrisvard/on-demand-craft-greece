import React from 'react';
import { Link } from 'react-router-dom';

export interface Crumb { label: string; to?: string }

/** Breadcrumb trail: ordered list, the last item is the current page (aria-current, not a link). */
export function Breadcrumbs({ items, label, className = '' }: { items: Crumb[]; label: string; className?: string }) {
  if (items.length < 2) return null;
  return (
    <nav aria-label={label} className={`mh-small ${className}`}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 list-none m-0 p-0">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`} className="inline-flex items-center gap-2 min-w-0">
              {last || !c.to
                ? <span aria-current={last ? 'page' : undefined} className="font-semibold [overflow-wrap:anywhere]">{c.label}</span>
                : <Link to={c.to} className="text-mh-graphite underline decoration-mh-rule underline-offset-4 hover:text-mh-teal hover:decoration-mh-turq">{c.label}</Link>}
              {!last && <span aria-hidden="true" className="mh-muted">/</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
