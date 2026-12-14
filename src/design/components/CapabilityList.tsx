import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Box, Cog, Layers, Shapes, Sparkles, Wrench, Zap, type LucideIcon } from 'lucide-react';

export interface CapabilityItem { to: string; name: string; summary: string; icon?: LucideIcon }

/** Decorative icon per service slug (src/design/nav.ts SERVICES_NAV). */
export const SERVICE_ICONS: Record<string, LucideIcon> = {
  'cnc-machining': Cog,
  'sheet-metal': Layers,
  '3d-printing': Box,
  'injection-molding': Shapes,
  'surface-finishes': Sparkles,
  'rapid-prototyping': Zap,
};

/** Icon for an item: the one passed in, else the service slug at the end of its path, else a generic tool. */
function iconFor(it: CapabilityItem): LucideIcon {
  if (it.icon) return it.icon;
  const slug = it.to.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
  return SERVICE_ICONS[slug] ?? Wrench;
}

/**
 * Processes as a card grid: icon tile, name (H3, the link), one line, the link label. The whole card is
 * clickable (the name's link is stretched over it); the label stays a separate link for screen readers.
 */
export function CapabilityList({ items, linkLabel }: { items: CapabilityItem[]; linkLabel: string }) {
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 list-none m-0 p-0">
      {items.map((it) => {
        const Icon = iconFor(it);
        return (
          <li key={it.to} className="mh-card mh-card-link group relative flex flex-col p-6 md:p-[26px]">
            <span className="mh-icon-tile" aria-hidden="true"><Icon className="w-6 h-6" strokeWidth={1.8} /></span>
            <h3 className="m-0 mt-[18px] font-display font-bold text-[20px] leading-[1.25] tracking-[-0.01em] text-mh-graphite [overflow-wrap:anywhere]">
              <Link to={it.to} className="text-mh-graphite no-underline group-hover:text-mh-teal transition-colors duration-200 after:absolute after:inset-0 after:rounded-[var(--mh-radius)] after:content-['']">{it.name}</Link>
            </h3>
            <p className="m-0 mt-2 flex-1 text-[15.5px] leading-[25px] text-mh-slate">{it.summary}</p>
            <Link to={it.to} className="mh-link relative z-[1] mt-[18px] inline-flex items-center gap-1.5 self-start text-[15px]" aria-label={`${linkLabel}: ${it.name}`}>
              {linkLabel}<ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
