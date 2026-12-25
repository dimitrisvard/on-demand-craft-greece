import React from 'react';

/**
 * Closing call to action: a rounded navy box on the page ground with heading, one sentence, the white quote
 * button and one outline button. No drop zone. `note` is an optional second paragraph.
 */
export function CtaBand({ title, text, note, actions }: { title: string; text: string; note?: React.ReactNode; actions: React.ReactNode }) {
  return (
    <section className="mh-cta pt-6 pb-[88px] max-lg:pb-16 max-sm:pb-12">
      <div className="mh-wrap">
        <div className="mh-dark mh-cta-box px-6 py-9 sm:px-10 sm:py-12 lg:px-14 lg:py-14 flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-[640px]">
            <h2 className="mh-h2 !text-[clamp(28px,3vw,38px)] !leading-[1.15]">{title}</h2>
            <p className="mh-intro !text-[18px] !text-[#CBD5E1]">{text}</p>
            {note && <p className="mh-intro !mt-3 !text-[16px] !text-[#CBD5E1]">{note}</p>}
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">{actions}</div>
        </div>
      </div>
    </section>
  );
}
