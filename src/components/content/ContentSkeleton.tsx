import React from 'react';
import { HERO_CLS, HeroGrid } from './HeroGrid';

/**
 * Loading state of a content page: the shapes of the page head and two sections of cards in the desk colour.
 * Static (no pulse), so nothing moves for people who prefer reduced motion, and aria-busy for assistive tech.
 */
const Bar: React.FC<{ className: string }> = ({ className }) => <div className={`bg-mh-desk rounded-[6px] ${className}`} />;

const ContentSkeleton: React.FC = () => (
  <main id="main" className="mh min-h-[70vh]" aria-busy="true">
    <section className={HERO_CLS}>
      <HeroGrid />
      <div className="mh-wrap relative pt-6 pb-12 md:pb-16">
        <Bar className="h-4 w-40" />
        <Bar className="h-12 md:h-16 w-3/4 max-w-[640px] mt-8" />
        <Bar className="h-5 w-full max-w-[680px] mt-6" />
        <Bar className="h-5 w-5/6 max-w-[560px] mt-3" />
      </div>
    </section>
    {[0, 1].map((k) => (
      <section key={k} className="mh-section">
        <div className="mh-wrap">
          <Bar className="h-9 w-1/3 max-w-[360px]" />
          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="mh-card p-6">
                <Bar className="h-5 w-1/2" />
                <Bar className="h-4 w-full mt-3" />
              </div>
            ))}
          </div>
        </div>
      </section>
    ))}
  </main>
);

export default ContentSkeleton;
