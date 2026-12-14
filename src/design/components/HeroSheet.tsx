import React from 'react';
import { TechnicalDrawing } from './TechnicalDrawing';
import { TitleBlock, TitleCell } from './TitleBlock';

interface Props {
  title: string;
  lead: string;
  actions: React.ReactNode;
  cells: TitleCell[];
}

/**
 * Home page only: white-to-slate hero with a faint drawing grid. Left: H1, one sentence, two buttons. Right:
 * the dimensioned drawing in a white rounded card. Under it, a white strip with the confirmed title-block facts
 * (unconfirmed facts are not shown). No form, no drop zone.
 */
export function HeroSheet({ title, lead, actions, cells }: Props) {
  return (
    <section className="mh-hero">
      <div className="mh-wrap grid items-center gap-12 pt-11 pb-14 md:pt-16 md:pb-16 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14 lg:py-[72px]">
        <div>
          <h1 className="mh-h1-home">{title}</h1>
          <p className="mh-lead mt-[22px] mb-0 max-w-[54ch]">{lead}</p>
          <div className="flex flex-wrap gap-3 mt-8">{actions}</div>
        </div>
        <div className="rounded-2xl border border-mh-rule bg-white p-5 sm:p-7 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.35)]">
          <TechnicalDrawing />
        </div>
      </div>
      <div className="bg-white border-y border-mh-rule">
        <div className="mh-wrap">
          <TitleBlock cells={cells} />
        </div>
      </div>
    </section>
  );
}
