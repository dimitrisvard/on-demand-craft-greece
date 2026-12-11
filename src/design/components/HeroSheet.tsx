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
 * Home page only: a white drawing sheet with a 1.5px graphite frame lying on the desk ground. Left: H1,
 * one sentence, two buttons. Right: the dimensioned drawing. Bottom right: the title block with confirmed
 * facts. No form, no drop zone, no numbers strip.
 */
export function HeroSheet({ title, lead, actions, cells }: Props) {
  return (
    <section className="mh-desk py-7 md:py-7">
      <div className="mh-wrap">
        <div className="bg-white p-3 shadow-[0_10px_30px_rgba(35,40,43,0.10)]">
          <div className="border-[1.5px] border-mh-graphite">
            <div className="grid gap-8 lg:grid-cols-[1fr_1.05fr] items-center px-6 pt-10 pb-8 md:px-14 md:pt-14">
              <div>
                <h1 className="mh-h1-home">{title}</h1>
                <p className="mh-lead mt-7 mb-0 max-w-[44ch]">{lead}</p>
                <div className="flex flex-wrap gap-3 mt-8">{actions}</div>
              </div>
              <TechnicalDrawing />
            </div>
            <div className="lg:ml-[29%] -mb-[1.5px] -mr-[1.5px]">
              <TitleBlock cells={cells} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
