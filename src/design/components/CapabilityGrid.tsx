import React from 'react';

export interface CapabilityGridItem { title: string; text?: React.ReactNode }

/**
 * Sub-processes of one service as a ruled grid: hairline-separated cells inside a graphite top rule, no
 * cards, no shadows. One column on phones, two on tablets, three on desktops.
 */
export function CapabilityGrid({ items, headingLevel = 3 }: { items: CapabilityGridItem[]; headingLevel?: 3 | 4 }) {
  if (!items.length) return null;
  const H = headingLevel === 3 ? 'h3' : 'h4';
  return (
    <ul className="grid sm:grid-cols-2 lg:grid-cols-3 list-none m-0 p-0 border-t-[1.5px] border-mh-graphite">
      {items.map((it, i) => (
        <li key={`${it.title}-${i}`} className="border-b border-mh-rule py-5 sm:pr-8">
          <H className="m-0 font-display font-bold text-[21px] leading-[1.2] [hyphens:auto] [overflow-wrap:anywhere]">{it.title}</H>
          {it.text && <p className="m-0 mt-2 text-[16px] leading-[26px] mh-muted">{it.text}</p>}
        </li>
      ))}
    </ul>
  );
}
