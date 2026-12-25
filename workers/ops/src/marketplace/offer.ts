// The offer card of one marketplace request (roadmap WP 6.1): a hand-over draft with the fit, the facts, the draft cost
// and an offer text to paste. The owner opens the marketplace and submits by hand; nothing here signs in or sends.
//
// Rules
//   - Cost and margin stand in the details, which staff see. The offer text (body) holds the price at most.
//   - The draft cost is what a partner answered for the request staff made of it (request.ts), and the price is that cost
//     with the owner's margin rule (WP 4.2). Without a partner cost the card says "needs cost" and the text has a gap.
//   - The offer text uses the words of the offer PDF in the buyer's language, and the delivery time every offer has; a
//     partner who needs longer leaves a gap for the owner to fill.
//   - A cost or a later deadline that arrives later changes the waiting card (refreshOffer). While the request is open it
//     also brings back a card that closed without a decision: a partner may answer after the 7 days of the card, and a
//     deadline that had closed the card may be extended. A rejected or approved card stays as it is.
//   - A text the owner has edited stays as he left it.

import { DELIVERY_WORKING_DAYS, quotePdfText } from '../../../shared/src/mail/quote-pdf-messages';
import { requestLanguage } from '../../../shared/src/mail/customer-messages.js';
import { countryKey, FIT_LIMITS_FLAG, fitScore, limitsOf, type FitLimits, type FitScore } from '../../../shared/src/business/fit-score';
import { factsOfPlatform, isMarketplace, MARKETPLACES, PLATFORM_FACT_KEYS, PLATFORM_FACTS, quantityOf, TECHPILOT_FLAG } from '../../../shared/src/business/marketplaces';
import { percentText } from '../../../shared/src/business/partner-cost';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import { loadActiveRules } from '../db/repos/pricing';
import { cardIsMissing, reopenDraft, reviseDraft, type NewDraft } from '../drafts/index';
import { draftByKey, type DraftRow } from '../drafts/store';
import type { OpsEnv } from '../env';
import { partnerCostsFor } from '../partner-cost/quote';
import type { Ports } from '../ports/index';
import { calculateQuote } from '../pricing/calc';
import { buildLines, type PartRow } from '../pricing/lines';
import { isOpen, TABLE, type PlatformRow } from './store';

export const SHORTLIST_AGENT = 'techpilot' as const;
export const SUBJECT_TYPE = 'techpilot_rfq';
const GAP = '____';

/** One draft per request, for ever: a request is suggested once. */
export const offerKey = (r: Pick<PlatformRow, 'marketplace' | 'request_number'>): string => `${r.marketplace}:${r.request_number}`;

export interface OfferLine {
  name: string;
  quantity: number | null;
  /** EUR for one part, net; null = no partner cost. */
  cost: number | null;
  cost_quantity: number | null;
  lead_time_days: number | null;
  /** Fraction of the price; null without the owner's rule. */
  margin: number | null;
  price: number | null;
}

export interface OfferCost {
  lines: OfferLine[];
  surcharge: number | null;
}

/** The lines of the request with what partners answered; 'unknown' when the costs could not be read now. */
export async function costOf(env: OpsEnv, db: Db, row: PlatformRow, at: Date): Promise<OfferCost | 'unknown'> {
  const none: OfferCost = { lines: [{ name: row.title, quantity: quantityOf(row.facts.quantity), cost: null, cost_quantity: null, lead_time_days: null, margin: null, price: null }], surcharge: null };
  if (!row.rfq_id) return none;
  const rfq = (await db.select<{ country: string | null; parts_details: PartRow[] | null }>('rfqs', { columns: 'country,parts_details', filters: [['id', 'eq', row.rfq_id]], limit: 1 }))[0];
  if (!rfq || !Array.isArray(rfq.parts_details) || rfq.parts_details.length === 0) return none;
  const costs = await partnerCostsFor(env, db, row.rfq_id, row.tenant_id);
  if (costs === null) return 'unknown';
  const quote = calculateQuote({ lines: buildLines({ parts: rfq.parts_details, files: [], jobs: [] }), rules: await loadActiveRules(db, row.tenant_id, at), catalog: [], rules_version: '', country: rfq.country, partner_costs: costs });
  const lines = quote.lines.map((l) => ({
    name: quote.lines.length === 1 ? row.title : l.product_name,
    quantity: quote.lines.length === 1 && quantityOf(row.facts.quantity) === null && l.qty === 1 ? null : l.qty,
    cost: l.partner_cost?.unit_cost ?? null,
    cost_quantity: l.partner_cost?.quantity ?? null,
    lead_time_days: l.partner_cost?.lead_time_days ?? null,
    margin: l.partner_price?.margin ?? null,
    price: l.partner_price?.unit_price ?? null,
  }));
  return { lines, surcharge: lines.every((l) => l.price !== null) ? (quote.min_order_surcharge ?? null) : null };
}

const eur = (n: number): string => `${n.toFixed(2)} EUR`;

function costDetails(cost: OfferCost): NonNullable<NewDraft['details']> {
  const many = cost.lines.length > 1;
  const say = (l: OfferLine): string => {
    if (l.cost === null) return 'needs cost';
    const parts = [`${eur(l.cost)} each for ${l.cost_quantity} pcs`, ...(l.lead_time_days === null ? [] : [`${l.lead_time_days} working days`])];
    parts.push(l.price === null ? 'no price: enter your margin on partner costs' : `margin ${percentText(l.margin ?? 0)}, price ${eur(l.price)} each`);
    return parts.join('; ');
  };
  return [
    ...(cost.lines.every((l) => l.cost === null) ? [{ label: 'Draft cost', value: 'needs cost' }] : cost.lines.slice(0, 5).map((l, i) => ({ label: `Draft cost${many ? ` ${i + 1}` : ''}`, value: say(l) }))),
    ...(cost.surcharge ? [{ label: 'Minimum order surcharge', value: eur(cost.surcharge) }] : []),
  ];
}

/** The text to paste, in the buyer's language; gaps where a value is not known. */
export function offerText(row: PlatformRow, cost: OfferCost): { language: string; body: string } {
  const language = requestLanguage({ country: row.facts.country ? countryKey(row.facts.country) : null });
  const t = (key: Parameters<typeof quotePdfText>[1], vars?: Record<string, string | number>) => quotePdfText(language, key, vars);
  const lead = Math.max(0, ...cost.lines.map((l) => l.lead_time_days ?? 0));
  const days = lead > DELIVERY_WORKING_DAYS ? GAP : DELIVERY_WORKING_DAYS;
  const body = [
    ...cost.lines.flatMap((l) => [`${t('col_part')}: ${l.name}`, `${t('col_qty')}: ${l.quantity ?? GAP}`, `${t('col_unit_price')}: ${l.price === null ? `${GAP} EUR` : eur(l.price)}`, '']),
    ...(cost.surcharge ? [`${t('surcharge_name')}: ${eur(cost.surcharge)}`] : []),
    `${t('delivery_time')}: ${t('delivery_value', { days })}`,
    t('pricing_note'),
    '',
    'Microns Hub',
  ].join('\n');
  return { language, body };
}

export async function fitLimits(env: OpsEnv, tenant: string): Promise<FitLimits> {
  return limitsOf((await readFlag(env, FIT_LIMITS_FLAG, tenant)).value);
}

export const fitOf = (row: PlatformRow, limits: FitLimits): FitScore => fitScore(factsOfPlatform(row), limits);

function fitDetails(fit: FitScore): NonNullable<NewDraft['details']> {
  const bad = fit.rules.filter((r) => r.result === 'no' || r.result === 'partly').map((r) => `${r.label.toLowerCase()}: ${r.reason}`);
  const open = fit.rules.filter((r) => r.result === 'not_checked').map((r) => `${r.label.toLowerCase()} (${r.reason})`);
  return [
    { label: 'Fit', value: [`${fit.score === null ? 'not checked' : `${fit.score} of 100`}, ${fit.checked} of ${fit.rules.length} rules checked`, ...bad].join('; ') },
    ...(open.length ? [{ label: 'Not checked', value: open.join(', ') }] : []),
  ];
}

export function offerDetails(row: PlatformRow, fit: FitScore, cost: OfferCost): NonNullable<NewDraft['details']> {
  const deadline = row.deadline ?? (row.facts.deadline ? `${row.facts.deadline} (not read as a date)` : 'not given');
  return [
    ...fitDetails(fit),
    { label: PLATFORM_FACTS.deadline, value: deadline },
    ...costDetails(cost),
    ...PLATFORM_FACT_KEYS.filter((k) => k !== 'deadline').map((k) => ({ label: PLATFORM_FACTS[k], value: row.facts[k] ?? 'not given' })),
    ...(row.url ? [] : [{ label: 'Link', value: 'none in the mail; search for the request number after you have signed in' }]),
  ];
}

/** Null when this build does not know the marketplace of the row. */
export function offerDraft(row: PlatformRow, limits: FitLimits, cost: OfferCost, runId?: string): NewDraft | null {
  if (!isMarketplace(row.marketplace)) return null;
  const m = MARKETPLACES[row.marketplace];
  return {
    channel: m.channel,
    source: SHORTLIST_AGENT,
    dedupe_key: offerKey(row),
    title: `${row.request_number} \u00b7 ${row.title}`,
    ...offerText(row, cost),
    target: `${m.label}, request ${row.request_number}`,
    target_url: row.url ?? m.home,
    details: offerDetails(row, fitOf(row, limits), cost),
    subject_type: SUBJECT_TYPE,
    subject_id: row.id,
    tenant_id: row.tenant_id,
    trigger: 'cron',
    ...(runId ? { parent_run_id: runId } : {}),
  };
}

const linesOf = (d: NewDraft['details'], label: RegExp): string => JSON.stringify((d ?? []).filter((x) => label.test(x.label)).map((x) => [x.label, x.value]));

/** The deadline on the card had passed when the card closed (and not: nobody answered in 7 days). */
function closedByDeadline(draft: DraftRow): boolean {
  const day = draft.details.find((x) => x.label === PLATFORM_FACTS.deadline)?.value ?? '';
  return /^\d{4}-\d\d-\d\d$/.test(day) && draft.finished_at !== null && day < draft.finished_at.slice(0, 10);
}

/** Puts the costs and the deadline that count now on the card of a request (see the rules); true when the card changed. */
export async function refreshOffer(env: OpsEnv, ports: Ports, row: PlatformRow): Promise<boolean> {
  if (!isMarketplace(row.marketplace)) return false;
  const draft = await draftByKey(ports.db, MARKETPLACES[row.marketplace].channel, offerKey(row));
  const now = ports.clock.now();
  const closed = draft?.status === 'expired' && draft.decided_at === null && isOpen(row, now);
  if (!draft || (draft.status !== 'pending' && !closed)) return false;
  const cost = await costOf(env, ports.db, row, now);
  if (cost === 'unknown') return false;
  const next = offerDraft(row, await fitLimits(env, row.tenant_id), cost) as NewDraft;
  const differs = (label: RegExp) => linesOf(draft.details, label) !== linesOf(next.details, label);
  const newCost = differs(/^(Draft cost|Minimum order)/);
  const newDeadline = differs(/^Deadline$/);
  const wanted = closed
    ? (newCost && cost.lines.some((l) => l.cost !== null)) || (newDeadline && closedByDeadline(draft))
    : newCost || newDeadline || (await cardIsMissing(ports, draft));
  if (!wanted) return false;
  const by = draft.versions.at(-1)?.by ?? SHORTLIST_AGENT;
  const edited = by !== SHORTLIST_AGENT;
  const what = [newDeadline ? 'deadline' : '', newCost || !newDeadline ? 'cost' : ''].filter(Boolean).join(' and the ');
  const revision = {
    subject: draft.subject,
    body: edited ? draft.body : next.body,
    details: next.details,
    meta: draft.meta,
    by,
    note: `The ${what} ${newDeadline && newCost ? 'have' : 'has'} changed${edited && newCost ? '; your text was kept, check its price' : ''}`,
  };
  return (await reopenDraft(env, ports, draft, revision, { tenant_id: row.tenant_id })) || reviseDraft(env, ports, draft, revision);
}

/** After a partner answered: the card of the marketplace request this RFQ was made from, if there is one. */
export async function refreshOfferOfRfq(env: OpsEnv, ports: Ports, rfqId: string): Promise<boolean> {
  const row = (await ports.db.select<PlatformRow & Record<string, unknown>>(TABLE, { filters: [['rfq_id', 'eq', rfqId]], limit: 1 }))[0];
  if (!row || !(await readFlag(env, TECHPILOT_FLAG, row.tenant_id)).enabled) return false;
  return refreshOffer(env, ports, row);
}
