import React from 'react';

/**
 * Page-head ground of the public pages (redesign 14 Dec 2026): white fading to the paper ground with a faint
 * 32px drawing grid in the top right. Purely decorative (aria-hidden, no text). Put it as the first child of a
 * section with HERO_CLS and give the content wrapper `relative`.
 */
export const HERO_CLS = 'relative overflow-hidden border-b border-mh-rule bg-[linear-gradient(180deg,#fff_0%,var(--mh-paper)_100%)]';

const GRID_STYLE: React.CSSProperties = {
  backgroundImage: 'linear-gradient(var(--mh-rule) 1px, transparent 1px), linear-gradient(90deg, var(--mh-rule) 1px, transparent 1px)',
  backgroundSize: '32px 32px',
  maskImage: 'radial-gradient(ellipse 60% 70% at 85% 30%, #000 10%, transparent 70%)',
  WebkitMaskImage: 'radial-gradient(ellipse 60% 70% at 85% 30%, #000 10%, transparent 70%)',
};

export const HeroGrid: React.FC = () => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-70" style={GRID_STYLE} />
);

/** Icon tile of the template: 46px rounded square, tint ground, blue icon. Decorative. */
export const IconTile: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <span aria-hidden="true" className={`inline-grid place-items-center shrink-0 w-[46px] h-[46px] rounded-[10px] bg-mh-tint text-mh-teal [&_svg]:w-6 [&_svg]:h-6 ${className}`}>
    {children}
  </span>
);

export default HeroGrid;
