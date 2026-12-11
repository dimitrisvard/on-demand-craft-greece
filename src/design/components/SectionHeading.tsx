import React from 'react';

interface Props {
  id?: string;
  title: string;
  intro?: string;
  /** Optional link shown on the right (desktop) or under the intro (mobile). */
  aside?: React.ReactNode;
  as?: 'h2' | 'h3';
}

/** Left-aligned section heading with an optional one-line intro. No eyebrow label above it. */
export function SectionHeading({ id, title, intro, aside, as = 'h2' }: Props) {
  const H = as;
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between mb-8 md:mb-10">
      <div>
        <H id={id} className={as === 'h2' ? 'mh-h2' : 'mh-h3'}>{title}</H>
        {intro && <p className="mh-intro">{intro}</p>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  );
}
