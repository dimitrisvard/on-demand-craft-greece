import React, { useEffect, useState } from 'react';

export interface InPageNavItem { id: string; label: string }

/**
 * Sticky in-page navigation for long templates. Plain anchor links (keyboard and screen-reader friendly,
 * no JavaScript needed to jump); the link of the section in view gets aria-current="location" and a blue
 * tint. Sticks under the public header (--mh-sticky-top). Scrolls horizontally on narrow screens instead of wrapping.
 */
export function InPageNav({ items, label }: { items: InPageNavItem[]; label: string }) {
  const [current, setCurrent] = useState<string | null>(items[0]?.id ?? null);
  // Callers build the items array on every render; observe again only when the section ids change.
  const ids = items.map((it) => it.id).join('|');

  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window) || !ids) return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.set(e.target.id, e.boundingClientRect.top);
        else visible.delete(e.target.id);
      }
      const first = ids.split('|').find((id) => visible.has(id));
      if (first) setCurrent(first);
    }, { rootMargin: '-60px 0px -55% 0px' });
    for (const id of ids.split('|')) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [ids]);

  if (items.length < 2) return null;
  return (
    <nav aria-label={label} className="mh-inpage sticky top-[var(--mh-sticky-top,0px)] z-40 bg-white/95 backdrop-blur-md border-y border-mh-rule">
      <div className="mh-wrap">
        <ul className="flex gap-1 overflow-x-auto list-none m-0 py-1 px-0 [scrollbar-width:thin]">
          {items.map((it) => {
            const active = current === it.id;
            return (
              <li key={it.id} className="shrink-0">
                <a
                  href={`#${it.id}`}
                  aria-current={active ? 'location' : undefined}
                  onClick={() => setCurrent(it.id)}
                  className={`inline-flex items-center min-h-[44px] px-3.5 rounded-lg text-[15px] font-semibold no-underline text-mh-slate transition-colors duration-200 hover:bg-mh-paper hover:text-mh-graphite focus-visible:[outline-offset:-2px] ${active ? '!bg-mh-tint !text-mh-teal' : ''}`}
                >
                  {it.label}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
