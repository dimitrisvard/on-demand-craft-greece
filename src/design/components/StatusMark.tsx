import React from 'react';

const COLORS = { ok: '#2F7D4F', warning: '#D08700', problem: '#C0362C', info: '#2B6CB0', neutral: '#8A9498' } as const;

/** 9px coloured square plus a text label. Never a pill, never colour alone. Dashboard and portal only. */
export function StatusMark({ tone, children }: { tone: keyof typeof COLORS; children: React.ReactNode }) {
  return <span className="mh-status" style={{ ['--mh-status' as string]: COLORS[tone] }}>{children}</span>;
}
