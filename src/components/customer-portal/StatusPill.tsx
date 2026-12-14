import React from 'react';

// Status pill of the redesign (14 Dec 2026): tinted rounded background, a dot and the word, so colour is never the
// only signal. Same tones and props as the design system's StatusMark, used by the quote flow and the portals.
export type StatusPillTone = 'ok' | 'warning' | 'problem' | 'info' | 'neutral' | 'violet';

const TONES: Record<StatusPillTone, string> = {
  ok: 'bg-[#ECFDF5] text-[#047857]',
  warning: 'bg-[#FFFBEB] text-[#92400E]',
  problem: 'bg-[#FEF2F2] text-[#B91C1C]',
  info: 'bg-[#E0F2FE] text-[#0369A1]',
  neutral: 'bg-[#F1F5F9] text-[#334155]',
  violet: 'bg-[#F5F3FF] text-[#5B21B6]',
};

export function StatusPill({ tone, children, className = '' }: { tone: StatusPillTone; children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-[3px] text-[12.5px] font-bold leading-[1.5] ${TONES[tone]} ${className}`}>
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {children}
    </span>
  );
}

export default StatusPill;
