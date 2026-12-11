import React from 'react';
import { Link } from 'react-router-dom';

export interface CapabilityItem { to: string; name: string; summary: string }

/** Ruled list of processes: name in the condensed face, one line, a link. */
export function CapabilityList({ items, linkLabel }: { items: CapabilityItem[]; linkLabel: string }) {
  return (
    <ul className="mh-ruled">
      {items.map((it) => (
        <li key={it.to} className="grid gap-1 md:grid-cols-[300px_1fr_auto] md:items-center md:gap-8 py-5">
          <h3 className="mh-h3 m-0"><Link to={it.to} className="text-mh-graphite no-underline hover:text-mh-teal">{it.name}</Link></h3>
          <p className="m-0 text-[16px]">{it.summary}</p>
          <Link to={it.to} className="mh-link text-[16px] justify-self-start" aria-label={`${linkLabel}: ${it.name}`}>{linkLabel}</Link>
        </li>
      ))}
    </ul>
  );
}
