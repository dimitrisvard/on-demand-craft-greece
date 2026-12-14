import React from 'react';
import { CircleCheck } from 'lucide-react';

export interface CapabilityGridItem { title: string; text?: React.ReactNode }

/**
 * Sub-processes of one service as a grid of white cards: icon tile, title, one or two lines. Not links.
 * One column on phones, two on tablets, three on desktops.
 */
export function CapabilityGrid({ items, headingLevel = 3 }: { items: CapabilityGridItem[]; headingLevel?: 3 | 4 }) {
  if (!items.length) return null;
  const H = headingLevel === 3 ? 'h3' : 'h4';
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 list-none m-0 p-0">
      {items.map((it, i) => (
        <li key={`${it.title}-${i}`} className="mh-card p-6">
          <span className="mh-icon-tile !w-10 !h-10" aria-hidden="true"><CircleCheck className="w-5 h-5" strokeWidth={1.8} /></span>
          <H className="m-0 mt-4 font-display font-bold text-[19px] leading-[1.25] tracking-[-0.01em] text-mh-graphite [hyphens:auto] [overflow-wrap:anywhere]">{it.title}</H>
          {it.text && <p className="m-0 mt-2 text-[15.5px] leading-[25px] text-mh-slate">{it.text}</p>}
        </li>
      ))}
    </ul>
  );
}
