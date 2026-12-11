import React from 'react';

export interface Step { title: string; text: string }

/** Four real steps, each under a graphite rule with its number. */
export function ProcessSteps({ steps }: { steps: Step[] }) {
  return (
    <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4 list-none m-0 p-0">
      {steps.map((s, i) => (
        <li key={s.title} className="border-t-[1.5px] border-mh-graphite pt-4">
          <span className="font-display font-bold text-[40px] leading-none" aria-hidden="true">{i + 1}</span>
          <h3 className="font-bold text-[18px] mt-3 mb-2">{s.title}</h3>
          <p className="m-0 text-[16px] leading-[26px] mh-muted">{s.text}</p>
        </li>
      ))}
    </ol>
  );
}
