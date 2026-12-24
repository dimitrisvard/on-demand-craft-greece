import React from 'react';
import { Link } from 'react-router-dom';
import type { ToolLink } from '../../../middleware/tools/view';

/** Calculators as white cards, the whole card a link target (roadmap WP 7.6). */
export const ToolCards: React.FC<{ tools: readonly ToolLink[] }> = ({ tools }) => (
  <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 list-none m-0 p-0">
    {tools.map((x) => (
      <li key={x.id} className="mh-card relative p-6 transition-colors duration-200 hover:border-mh-teal">
        <h3 className="m-0 font-display font-bold text-[19px] leading-[1.25] tracking-[-0.01em] text-mh-graphite [hyphens:auto] [overflow-wrap:anywhere]">
          <Link to={x.href} className="text-inherit no-underline hover:text-mh-teal after:absolute after:inset-0">{x.name}</Link>
        </h3>
        <p className="m-0 mt-2 text-[15.5px] leading-[25px] text-mh-slate">{x.lead}</p>
      </li>
    ))}
  </ul>
);

export default ToolCards;
