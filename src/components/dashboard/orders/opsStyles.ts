// Class strings shared by the dashboard operations pages (requests, orders, customers, suppliers, approvals,
// materials, inventory). Redesign of 14 Dec 2026: white 10px cards with hairline borders, navy 800 headings,
// Fira Code for IDs, money and dates, tinted status pills with a dot, #F8FAFC uppercase table headers and 44px rows.
// Visual only: nothing here changes data, text or behaviour.

/** Page header: H1 + short lead on the left, actions on the right. */
export const PAGE_HEAD = 'flex flex-wrap items-end justify-between gap-4';
export const PAGE_H1 = 'm-0 font-display text-2xl font-extrabold leading-tight tracking-[-0.02em] text-mh-graphite';
export const PAGE_LEAD = 'mt-0.5 mb-0 text-sm text-mh-muted';

/** White card, 1px rule border, 10px radius, no heavy shadow. */
export const CARD = 'rounded-[10px] border border-mh-rule bg-white';
/** Clickable card: blue border and soft shadow on hover. */
export const CARD_LINK = 'transition-[border-color,box-shadow] duration-200 hover:border-mh-teal hover:shadow-[0_6px_20px_-12px_rgba(3,105,161,0.4)]';
export const CARD_HEAD = 'flex flex-wrap items-center justify-between gap-3 border-b border-mh-rule px-4 py-3.5';
export const CARD_TITLE = 'm-0 text-[15px] font-bold text-mh-graphite';

/** KPI card: uppercase label, icon tile, Fira Code value. */
export const KPI = 'rounded-[10px] border border-mh-rule bg-white p-4';
export const KPI_LABEL = 'text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted';
export const KPI_ICON = 'grid h-[30px] w-[30px] shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal';
export const KPI_VALUE = 'mt-2.5 font-mono text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] text-mh-graphite tabular-nums';

/** Icon tile for section headers and empty states. */
export const ICON_TILE = 'grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-mh-tint text-mh-teal';

/** Filter bar controls. */
export const INPUT =
  'h-10 rounded-lg border border-mh-control bg-white px-3 text-sm text-mh-graphite placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-mh-teal/25 focus:border-mh-teal';
/** Full-width variant of INPUT (search fields). */
export const INPUT_FULL = `${INPUT} w-full`;
/** Segmented filter (status chips). */
export const SEG = 'inline-flex flex-wrap gap-0.5 rounded-lg border border-mh-rule-strong bg-white p-[3px]';
export const SEG_BTN = 'min-h-[32px] rounded-md px-3 text-[13px] font-semibold transition-colors duration-150';
export const SEG_ON = 'bg-mh-graphite text-white';
export const SEG_OFF = 'text-mh-muted hover:bg-mh-desk hover:text-mh-graphite';

/**
 * Data tables. The `!` utilities beat the global `table, th, td` !important rules of src/styles/blog-content.css
 * (all-side borders, padding, zebra rows, grey header) without editing that file.
 */
export const TABLE_WRAP = 'overflow-x-auto';
export const TABLE =
  'w-full !my-0 border-collapse text-[13.5px] [&_tr:nth-child(n)]:!bg-transparent [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:!bg-mh-paper';
export const TH =
  '!h-9 !bg-mh-paper !px-4 !py-0 !border-0 !border-b !border-solid !border-mh-rule !align-middle !text-[11.5px] !font-bold uppercase tracking-[0.05em] !text-mh-muted whitespace-nowrap min-w-0';
export const TD = '!h-11 !px-4 !py-2 !border-0 !border-b !border-solid !border-mh-rule !align-middle min-w-0 text-mh-slate';
export const NUM_TH = '!text-right';
export const NUM_TD = '!text-right font-mono tabular-nums';
/** Fira Code for IDs, dates and money. */
export const MONO = 'font-mono tabular-nums';
export const REF = 'font-mono text-[13px] font-semibold text-mh-teal hover:text-[#075985] hover:underline';

/** Status pills: rounded-full, tinted background, dot, the existing status word. */
export type PillTone = 'blue' | 'violet' | 'green' | 'amber' | 'red' | 'slate';
const PILL_BASE =
  "inline-flex items-center gap-1.5 rounded-full border-0 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap shadow-none before:h-1.5 before:w-1.5 before:shrink-0 before:rounded-full before:bg-current before:content-['']";
export const PILL_TONE: Record<PillTone, string> = {
  blue: 'bg-[#EFF6FF] text-mh-teal hover:bg-[#EFF6FF]',
  violet: 'bg-[#F5F3FF] text-[#5B21B6] hover:bg-[#F5F3FF]',
  green: 'bg-[#ECFDF5] text-[#047857] hover:bg-[#ECFDF5]',
  amber: 'bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]',
  red: 'bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEF2F2]',
  slate: 'bg-mh-desk text-mh-slate hover:bg-mh-desk',
};
export const pill = (tone: PillTone) => `${PILL_BASE} ${PILL_TONE[tone]}`;
/** Small outline tag (process, finish) without a dot. */
export const TAG = 'rounded-full border border-mh-rule bg-mh-paper px-2 py-0 text-[11px] font-semibold text-mh-slate';

/** Empty and loading states. */
export const EMPTY = 'flex flex-col items-center justify-center rounded-[10px] border border-dashed border-mh-rule-strong bg-white px-6 py-14 text-center';
export const SPINNER = 'h-8 w-8 animate-spin rounded-full border-2 border-mh-rule border-t-mh-teal motion-reduce:animate-none';

/** Detail pages: main column of cards and a side column of summary cards. */
export const DETAIL_GRID = 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start';
export const DT = 'text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted';
export const FILE_NAME = 'font-mono text-[13px] text-mh-graphite [overflow-wrap:anywhere]';
