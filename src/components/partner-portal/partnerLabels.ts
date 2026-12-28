// Visible words of the partner portal (step i18n-portal-dashboard): order and production statuses and the process
// badge, as i18n keys with English defaults. Stored values (orders.status, orders.production_status) are unchanged.
export type Translate = (key: string, fallback: string, options?: Record<string, unknown>) => string;

/** orders.status as a word. Unknown values are shown as stored, with spaces instead of underscores. */
export function orderStatusLabel(t: Translate, status: string | null | undefined): string {
  switch (status) {
    case 'new': return t('mh_pp_status_new', 'New');
    case 'pending': return t('mh_pp_status_pending', 'Pending');
    case 'in_progress': return t('mh_pp_status_in_progress', 'In progress');
    case 'production':
    case 'in_production': return t('mh_pp_status_production', 'In production');
    case 'ready': return t('mh_pp_status_ready', 'Ready');
    case 'shipped': return t('mh_pp_status_shipped', 'Shipped');
    case 'completed': return t('mh_pp_status_completed', 'Completed');
    case 'cancelled': return t('mh_pp_status_cancelled', 'Cancelled');
    default: return String(status ?? '').replace(/_/g, ' ');
  }
}

/** rfqs.status as staff read it on the dashboard home page. */
export function requestStatusLabel(t: Translate, status: string | null | undefined): string {
  switch (status) {
    case 'draft': return t('mh_dh_rfq_draft', 'Received');
    case 'sent': return t('mh_dh_rfq_quoted', 'Quoted');
    case 'received': return t('mh_dh_rfq_review', 'Under review');
    case 'approved': return t('mh_dh_rfq_approved', 'Approved');
    case 'rejected': return t('mh_dh_rfq_rejected', 'Rejected');
    default: return String(status ?? '').replace(/_/g, ' ');
  }
}

export type ProcessKind = 'cnc' | 'printing' | 'molding' | 'sheet' | 'laser' | 'turning' | 'other';

/** A process family from a stored process value or label, or from an order title. */
export function processKind(text: string | null | undefined): ProcessKind {
  const s = String(text ?? '').toLowerCase();
  if (s.includes('turn')) return 'turning';
  if (s.includes('cnc') || s.includes('mill') || s.includes('machin')) return 'cnc';
  if (s.includes('3d') || s.includes('print')) return 'printing';
  if (s.includes('injection') || s.includes('mold') || s.includes('mould')) return 'molding';
  if (s.includes('laser')) return 'laser';
  if (s.includes('sheet') || s.includes('metal')) return 'sheet';
  return 'other';
}

export function processKindLabel(t: Translate, kind: ProcessKind): string {
  switch (kind) {
    case 'cnc': return t('mh_pp_proc_cnc', 'CNC machining');
    case 'turning': return t('mh_q_proc_turning', 'CNC turning');
    case 'printing': return t('mh_q_proc_3d_printing', '3D printing');
    case 'molding': return t('mh_q_proc_injection_molding', 'Injection molding');
    case 'laser': return t('mh_pp_proc_laser', 'Laser cutting');
    case 'sheet': return t('mh_pp_proc_sheet', 'Sheet metal');
    default: return t('mh_pp_proc_other', 'Manufacturing');
  }
}

export const PROCESS_KIND_COLOR: Record<ProcessKind, string> = {
  cnc: 'bg-[#E0F2FE] text-[#0369A1] hover:bg-[#E0F2FE]',
  turning: 'bg-[#EEF2FF] text-[#3730A3] hover:bg-[#EEF2FF]',
  printing: 'bg-[#F5F3FF] text-[#5B21B6] hover:bg-[#F5F3FF]',
  molding: 'bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]',
  laser: 'bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEF2F2]',
  sheet: 'bg-[#F1F5F9] text-[#334155] hover:bg-[#F1F5F9]',
  other: 'bg-[#F1F5F9] text-[#475569] hover:bg-[#F1F5F9]',
};

/** A stored process (value such as "cnc-milling" or an English label) as a translated word; unknown text stays. */
export function processText(t: Translate, stored: string | null | undefined): string {
  const raw = String(stored ?? '').trim();
  if (!raw) return '';
  // The quote form stores "not-sure" when the customer asks us to recommend a process.
  if (raw.toLowerCase() === 'not-sure') return t('mh_q_not_sure', 'Not sure, recommend one');
  const kind = processKind(raw);
  return kind === 'other' ? raw : processKindLabel(t, kind);
}
