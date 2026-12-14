import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface Step { title: string; text: string }

/**
 * The real steps as cards for the navy band: step number in Fira Code, title, one or two lines and an
 * optional decorative icon per step. Place it inside a `.mh-dark` section.
 */
export function ProcessSteps({ steps, icons }: { steps: Step[]; icons?: LucideIcon[] }) {
  return (
    <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 list-none m-0 p-0">
      {steps.map((s, i) => {
        const Icon = icons?.[i];
        return (
          <li key={s.title} className="mh-step flex flex-col">
            <span className="mh-step-n" aria-hidden="true">{i + 1}</span>
            <h3 className="m-0 mt-3.5 font-display font-bold text-[19px] leading-[1.3] text-white">{s.title}</h3>
            <p className="m-0 mt-2 text-[15px] leading-[24px] text-[#CBD5E1]">{s.text}</p>
            {Icon && <Icon className="mt-auto pt-[18px] box-content w-[26px] h-[26px] text-white" strokeWidth={1.8} aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}
