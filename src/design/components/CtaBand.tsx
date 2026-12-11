import React from 'react';

/** Graphite band: heading, one sentence, the orange button and one outline button. No drop zone. */
export function CtaBand({ title, text, actions }: { title: string; text: string; actions: React.ReactNode }) {
  return (
    <section className="mh-dark mh-section">
      <div className="mh-wrap flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="mh-h2">{title}</h2>
          <p className="mh-intro text-[#C5CCCE]">{text}</p>
        </div>
        <div className="flex flex-wrap gap-3 shrink-0">{actions}</div>
      </div>
    </section>
  );
}
