import React from 'react';

// dot, text, tint per tone. Text colours are ≥ 4.5:1 on their tint.
const TONES = {
  ok: ['#059669', '#047857', '#ECFDF5'],
  warning: ['#D97706', '#92400E', '#FFFBEB'],
  problem: ['#DC2626', '#B91C1C', '#FEF2F2'],
  info: ['#0369A1', '#075985', '#E0F2FE'],
  neutral: ['#7C8BA0', '#475569', '#F1F5F9'],
} as const;

/** Status pill: tinted ground, coloured dot and the word. Colour is never the only signal. Dashboard and portal only. */
export function StatusMark({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  const [dot, fg, bg] = TONES[tone];
  return (
    <span className="mh-status mh-status-pill" style={{ ['--mh-status' as string]: dot, ['--mh-status-fg' as string]: fg, ['--mh-status-bg' as string]: bg }}>
      {children}
    </span>
  );
}
