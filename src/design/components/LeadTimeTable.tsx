import React from 'react';
import { SITE_FACTS } from '../facts';
import { SpecTable, SpecColumn } from './SpecTable';

export interface LeadTimeRow { tier: string; quantity: string; time: string }

/**
 * Lead-time table. Renders nothing until the owner has confirmed lead times (manual item M-09:
 * SITE_FACTS.leadTime stays null until then), whatever rows a caller passes in. Rule 8.
 */
export function LeadTimeTable({ rows, headers, caption }: { rows: LeadTimeRow[]; headers: { tier: string; quantity: string; time: string }; caption?: string }) {
  if (!SITE_FACTS.leadTime || !rows.length) return null;
  const columns: SpecColumn[] = [
    { key: 'tier', header: headers.tier },
    { key: 'quantity', header: headers.quantity },
    { key: 'time', header: headers.time },
  ];
  return <SpecTable columns={columns} rows={rows.map((r) => ({ tier: r.tier, quantity: r.quantity, time: r.time }))} caption={caption} />;
}
