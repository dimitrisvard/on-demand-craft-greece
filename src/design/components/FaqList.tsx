import React from 'react';
import { Plus } from 'lucide-react';

export interface FaqItem { q: string; a: React.ReactNode }

/** FAQ on native <details>: keyboard accessible, answers stay in the DOM when closed. */
export function FaqList({ items, firstOpen = true }: { items: FaqItem[]; firstOpen?: boolean }) {
  return (
    <div className="mh-faq border-t-[1.5px] border-mh-graphite">
      {items.map((it, i) => (
        <details key={it.q} open={firstOpen && i === 0} className="border-b border-mh-rule">
          <summary>{it.q}<Plus className="mh-faq-icon w-5 h-5" aria-hidden="true" /></summary>
          <div className="text-[16px] leading-[27px]">{it.a}</div>
        </details>
      ))}
    </div>
  );
}
