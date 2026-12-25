// What the Monday brief says beyond the weekly figures of collect.ts (roadmap WP 1.7): mail trouble, form errors, AI cost
// against each cap, open findings of the site check, and the list "Needs you".
//
// Figures (additionRows() of render.ts prints them; scripts/roadmap/digest-figures.v2.sql is the spot check)
//   mail    business events mail_bounced and mail_complained of the reported week: every mail of the system, one event
//           per mail (routes/marketing-webhook.ts). The section Marketing counts campaign mails only.
//   forms   table form_errors of the reported week, by form and reason (data-plane/form-errors.ts)
//   costs   per flag with paid AI calls: spent since the first of the month (UTC, now) and the cap; the same numbers as
//           on "Agent switches"
//   site    findings the nightly audit still sees (now) and those it stopped seeing in the reported week
//   design_offices  (WP 10.8) applications of the reported week; without a decision, approved, and approved but not signed in yet
//           (now). Counts only, null without a row.
//   directories  entries in supplier directories (WP 6.3): proposed and submitted in the reported week; listed, and listed
//           ones whose page is gone or no longer names our website (now). Empty without a row, so the section is left out.
//   replacement  requests of the page "Part no longer available?" (WP 10.7) of the reported week, and those that need a
//           drawing and a person's check. Left out in a week without one.
//   ai_visibility  answers of the newest measurement of WP 9.3, at most VISIBILITY_DAYS old (now): how many, how many name us,
//           the best place, day and models, and how many answers the run had planned (from its output). Only while its switch is on; null without an answer, so the line is left out.
//   suppliers  supplier enquiries (WP 9.5): received in the reported week; without a decision, and accepted but not yet a
//           partner (now). Counts only, empty without a row.
//
// "Needs you": fixed rules, no model; at most one item per rule, so at most three, always in this order
//   1 approval  the oldest run that waits for a decision (it has a card with a live token; a parked run has none). A
//               button that waits for a parcel (WAITS_BY_NATURE of stuck.ts) is no overdue decision.
//   2 request   the oldest request of the last REQUEST_LOOKBACK_DAYS days in status draft or received that nobody quoted
//               (wasQuoted: status and prices, an e-mailed quote, a quote_sent event). A request staff made themselves of a
//               marketplace request (WP 6.1) waits for no answer and does not count. Older ones are left out: one
//               forgotten request would hide every new one.
//   3 blocked   the first of these facts, each of which only a person can change:
//                 a flag that is on while something it needs is missing (flags/needs.ts, order of the flag list);
//                 a job whose newest stopped run ended with config_missing: a run finished in the last
//                 BLOCKED_LOOKBACK_DAYS days, or a Workflow run that waits on its failure card, however old
//                 (agents/runs.ts failRun);
//                 the newest completed poll of the mail reader says that a Gmail account refuses its access;
//                 the newest answer of Xometry to its reader is a refusal;
//                 the newest Search Console report (WP 7.2) says that Google wants to be connected;
//                 the newest run of the daily shortlist (WP 6.2) was refused by the mailbox or by a missing entry;
//                 the radar (WP 10.2) has no country to look in, or nobody to ask for the headcount of its companies
//                 an order whose VAT number is wrong or could not be checked, and nobody has looked at it (WP 8.2)
//               A job that is switched off is left out: it makes no newer run that could clear an old fact.
//
// Rules
//   - The result is a step result: figures, ids, dates and fixed sentences. No name, address or text of a customer;
//     the title of a card and the parts of a request are read or compared here and stay here.
//   - Needs that only microns-site can answer (worker 'site') are skipped: this Worker does not know them.

import { needsPerson } from '../../../shared/src/business/replacement-part';
import { outreachStateText } from '../../../shared/src/business/outreach';
import { flagSpec, FLAG_REGISTRY, monthlyCapCents, type FlagKey, type FlagRegistry } from '../../../shared/src/flags/registry';
import { DEFAULT_TENANT_ID } from '../agents/flags';
import { AI_VISIBILITY_FLAG, ANSWERS_TABLE } from '../ai-visibility/index';
import { flagSpend, monthSpend } from '../agents/monthly-cap';
import { wasQuoted } from '../business/row-events';
import { flagKeyFor } from '../cron/dispatcher';
import { POLLER_AGENT } from '../cron/gmail-poller';
import { FORM_ERRORS_TABLE, QUOTE_FORM } from '../data-plane/form-errors';
import { draftsWaiting, engineSettings } from '../content/engine';
import { CONTENT_FLAG } from '../content/flag';
import type { Db, Row } from '../db/postgrest';
import { listFlags } from '../db/repos/feature-flags';
import { settleListings } from '../directories/store';
import type { OpsEnv } from '../env';
import { missingNeeds } from '../flags/needs';
import { ownRequests } from '../marketplace/store';
import { ORDER_FLAG } from '../orders/facts';
import { STATUS_AGENT } from '../orders/status-card';
import { siteFindings, type SiteFindingsSummary } from '../site-findings/repair';
import { flaggedOrders, VAT_FLAG } from '../vat/index';
import { XOMETRY_AGENT, XOMETRY_FLAG } from '../xometry/tick';
import { readAll, type DigestWindow } from './collect';
import { WAITS_BY_NATURE } from './stuck';

const DAY_MS = 86_400_000;
export const REQUEST_LOOKBACK_DAYS = 60;
export const BLOCKED_LOOKBACK_DAYS = 7;
export const NEEDS_YOU_MAX = 3;
export const VISIBILITY_DAYS = 8;

export interface CostLine {
  key: string;
  label: string;
  spent_cents: number;
  /** null = no cap. */
  cap_cents: number | null;
  /** Runs of a model without a known price; their cost is not in spent_cents. */
  unpriced_runs: number;
}

export interface NeedItem {
  rule: 'approval' | 'request' | 'blocked';
  text: string;
  /** Dashboard page. */
  path: string;
}

export interface DigestAdditions {
  mail: { bounced: number; complained: number };
  /** Form -> reason -> count; the quote form is always there. */
  forms: Record<string, Record<string, number>>;
  costs: CostLine[];
  site: SiteFindingsSummary;
  /** Design offices (WP 10.8); null while there is none. Missing in a result stored before. */
  design_offices?: { received: number; waiting: number; approved: number; not_connected: number } | null;
  /** Missing in a result stored before WP 6.3. */
  directories?: { proposed: number; submitted: number; listed: number; lost: number } | null;
  /** Missing in a result stored before WP 10.7. */
  replacement?: { received: number; person: number } | null;
  /** Missing in a result stored before WP 9.3. */
  ai_visibility?: { answers: number; /** null = the run left no figures: it did not end. */ planned: number | null; named: number; best_position: number | null; asked_on: string; models: string[] } | null;
  /** Supplier enquiries of the website (WP 9.5); null while there is none. Missing in a result stored before. */
  suppliers?: { received: number; waiting: number; accepted: number } | null;
  needs_you: NeedItem[];
}

const APPROVALS = '/dashboard/approvals';

/** What a card asks for, by output.card_kind. */
const CARD_WORDS: Readonly<Record<string, string>> = {
  intake: 'a request from a mail',
  quote: 'a quote',
  reply: 'a customer reply',
  handoff: 'the papers for a partner',
  reorder: 'a material order',
  failure: 'a failed run',
  draft: 'a drafted text',
};

const minutes = (iso: unknown): string => `${new Date(String(iso)).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const byTime = (column: string) => (a: Row, b: Row): number => Date.parse(String(a[column])) - Date.parse(String(b[column])) || (String(a.id) < String(b.id) ? -1 : 1);

// ----- figures -----

export async function collectMail(db: Db, w: DigestWindow): Promise<DigestAdditions['mail']> {
  const rows = await readAll<Row>(db, 'business_events', 'id,type', [['type', 'in', ['mail_bounced', 'mail_complained']], ['created_at', 'gte', w.start], ['created_at', 'lt', w.end]]);
  const complained = rows.filter((r) => r.type === 'mail_complained').length;
  return { bounced: rows.length - complained, complained };
}

export async function collectForms(db: Db, w: DigestWindow): Promise<DigestAdditions['forms']> {
  const rows = await readAll<Row>(db, FORM_ERRORS_TABLE, 'id,form,reason,count', [['day', 'gte', w.start.slice(0, 10)], ['day', 'lt', w.end.slice(0, 10)]]);
  const out: DigestAdditions['forms'] = { [QUOTE_FORM]: {} };
  for (const r of rows) {
    const form = (out[String(r.form)] ??= {});
    form[String(r.reason)] = (form[String(r.reason)] ?? 0) + (Number(r.count) || 0);
  }
  return out;
}

export async function collectCosts(db: Db, values: ReadonlyMap<string, Readonly<Record<string, unknown>>>, now: Date, tenant: string, registry: FlagRegistry): Promise<CostLine[]> {
  const paid = Object.entries(registry).flatMap(([key, spec]) => (spec.cost ? [{ key, label: spec.label, agents: spec.cost.agents }] : []));
  const spend = await monthSpend(db, [...new Set(paid.flatMap((p) => p.agents))], now, tenant);
  return paid.map(({ key, label, agents }) => ({ key, label, ...flagSpend(spend, agents), cap_cents: monthlyCapCents(key, values.get(key), registry) }));
}

export async function collectDesignOffices(db: Db, w: DigestWindow): Promise<DigestAdditions['design_offices']> {
  const rows = await readAll<Row>(db, 'design_offices', 'id,status,user_id,created_at', []);
  if (rows.length === 0) return null;
  const at = (r: Row) => Date.parse(String(r.created_at));
  return {
    received: rows.filter((r) => at(r) >= Date.parse(w.start) && at(r) < Date.parse(w.end)).length, waiting: rows.filter((r) => r.status === 'applied').length,
    approved: rows.filter((r) => r.status === 'approved').length, not_connected: rows.filter((r) => r.status === 'approved' && !r.user_id).length,
  };
}

export async function collectDirectories(db: Db, w: DigestWindow, now: Date): Promise<DigestAdditions['directories']> {
  // Decisions on the cards first: with the job switched off nothing else may have brought them into the rows.
  const rows = await settleListings(db, now);
  if (rows.length === 0) return null;
  const inWeek = (at: string | null) => at !== null && Date.parse(at) >= Date.parse(w.start) && Date.parse(at) < Date.parse(w.end);
  const listed = rows.filter((r) => r.status === 'listed');
  return {
    proposed: rows.filter((r) => inWeek(r.created_at)).length, submitted: rows.filter((r) => inWeek(r.submitted_at)).length,
    listed: listed.length, lost: listed.filter((r) => r.link_state === 'gone' || r.link_state === 'no_link').length,
  };
}

export async function collectReplacement(db: Db, w: DigestWindow): Promise<DigestAdditions['replacement']> {
  // One row per request, keyed by it (readAll() needs an id).
  const rows = await db.select<Row>('replacement_requests', { columns: 'rfq_id,safety', filters: [['created_at', 'gte', w.start], ['created_at', 'lt', w.end]], limit: 1000 });
  return rows.length === 0 ? null : { received: rows.length, person: rows.filter((r) => needsPerson(r.safety)).length };
}

export async function collectAiVisibility(db: Db, now: Date): Promise<DigestAdditions['ai_visibility']> {
  const since = new Date(now.getTime() - VISIBILITY_DAYS * DAY_MS).toISOString();
  const rows = await readAll<Row>(db, ANSWERS_TABLE, 'id,iso_week,model,named,position,agent_run_id,created_at', [['created_at', 'gte', since]]);
  const newest = rows.map((r) => String(r.iso_week)).sort().at(-1);
  const answers = rows.filter((r) => r.iso_week === newest).sort(byTime('created_at'));
  if (answers.length === 0) return null;
  const runs = [...new Set(answers.flatMap((r) => (typeof r.agent_run_id === 'string' ? [r.agent_run_id] : [])))];
  const outputs = runs.length > 0 ? await readAll<Row>(db, 'agent_runs', 'id,output', [['id', 'in', runs]]) : [];
  const planned = outputs.flatMap((r) => { const n = (r.output as { planned?: unknown } | null)?.planned; return typeof n === 'number' ? [n] : []; });
  const places = answers.flatMap((r) => (typeof r.position === 'number' ? [r.position] : []));
  return {
    answers: answers.length, planned: planned.length > 0 ? Math.max(...planned) : null, named: answers.filter((r) => r.named === true).length, best_position: places.length > 0 ? Math.min(...places) : null,
    asked_on: new Date(String(answers[0].created_at)).toISOString().slice(0, 10), models: [...new Set(answers.map((r) => String(r.model)))].sort(),
  };
}

export async function collectSuppliers(db: Db, w: DigestWindow): Promise<DigestAdditions['suppliers']> {
  const rows = await readAll<Row>(db, 'supplier_applications', 'id,state,created_at', []);
  if (rows.length === 0) return null;
  const of = (state: string) => rows.filter((r) => r.state === state).length;
  return { received: rows.filter((r) => Date.parse(String(r.created_at)) >= Date.parse(w.start) && Date.parse(String(r.created_at)) < Date.parse(w.end)).length, waiting: of('new'), accepted: of('accepted') };
}

// ----- needs you -----

async function oldestApproval(db: Db): Promise<NeedItem | null> {
  const waiting = await readAll<Row>(db, 'agent_runs', 'id,agent,started_at,approval_token_sha256', [['status', 'eq', 'waiting_human']]);
  const run = waiting.filter((r) => typeof r.approval_token_sha256 === 'string' && !WAITS_BY_NATURE.includes(String(r.agent))).sort(byTime('started_at'))[0];
  if (!run) return null;
  const [full] = await db.select<Row>('agent_runs', { columns: 'output', filters: [['id', 'eq', String(run.id)]], limit: 1 });
  const kind = String((full?.output as { card_kind?: unknown } | null | undefined)?.card_kind);
  const what = Object.prototype.hasOwnProperty.call(CARD_WORDS, kind) ? CARD_WORDS[kind] : String(run.agent);
  return { rule: 'approval', text: `Decide about ${what}: the oldest open approval, from ${minutes(run.started_at)}`, path: `${APPROVALS}?run=${encodeURIComponent(String(run.id))}` };
}

async function oldestRequest(db: Db, now: Date): Promise<NeedItem | null> {
  const since = new Date(now.getTime() - REQUEST_LOOKBACK_DAYS * DAY_MS).toISOString();
  const rows = await readAll<Row>(db, 'rfqs', 'id,rfq_number,status,source,created_at', [['status', 'in', ['draft', 'received']], ['created_at', 'gte', since]]);
  const own = await ownRequests(db, rows.map((r) => ({ id: String(r.id), source: typeof r.source === 'string' ? r.source : null })));
  for (const r of rows.sort(byTime('created_at'))) {
    const id = String(r.id);
    if (own.has(id)) continue;
    // Only 'received' needs the prices to tell (business/quoted.ts).
    const [row] = r.status === 'received' ? await db.select<Row>('rfqs', { columns: 'status,parts_details', filters: [['id', 'eq', id]], limit: 1 }) : [r];
    if (!row || (await wasQuoted(db, id, row))) continue;
    const number = typeof r.rfq_number === 'string' && /^[A-Z]{3}-\d{8}-\d+$/.test(r.rfq_number) ? ` ${r.rfq_number}` : '';
    return { rule: 'request', text: `Answer request${number}: the oldest one without a quote, from ${minutes(r.created_at)}`, path: `/dashboard/requests/${encodeURIComponent(id)}` };
  }
  return null;
}

interface FlagState {
  on: ReadonlySet<string>;
  values: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
}

const isBlocked = (r: Row): boolean => /\bconfig_missing\b/.test(String(r.error));

/** Jobs whose switch has another name than the job. */
const SWITCH_OF: Readonly<Record<string, FlagKey>> = { [STATUS_AGENT]: ORDER_FLAG, 'growth.reddit_reply': 'agent.growth.reddit', drawing_check: 'site.drawing_check', phone: 'agent.voice' };

/** The switch of a job: as the dispatcher knows it, else 'agent.<job>' of the flag list (rfq_suggest, site_index). */
function switchOf(agent: string): string | null {
  const own = `agent.${agent}`;
  return flagKeyFor(agent) ?? (flagSpec(own) ? own : (SWITCH_OF[agent] ?? null));
}

/** Whether the switch of a job is on; a job without a switch counts as on. */
function jobIsOn(agent: string, env: OpsEnv, flags: FlagState): boolean {
  // The gates of cron/gmail-poller.ts and, for the two marketing jobs, of cron/schedule.ts.
  if (agent === POLLER_AGENT) return flags.on.has('agent.quote') || flags.values.get('agent.quote')?.campaign_replies === true;
  if (agent === 'marketing.followups') return env.MARKETING_FOLLOWUPS_ENABLED === 'true';
  if (agent === 'marketing.warmup') return env.MARKETING_WARMUP_ENABLED === 'true';
  // 'content_daily.translate' and the like run under the switch of 'content_daily'.
  const key = switchOf(agent) ?? switchOf(agent.split('.')[0]);
  return key === null || flags.on.has(key);
}

/** The newest stopped run of the first job (by name) that is on and stopped for a missing setting. Runs count from the
 *  moment they stopped: a quote run can be open for days. */
async function jobWithoutSetting(env: OpsEnv, db: Db, flags: FlagState, since: string): Promise<Row | null> {
  const failed = await readAll<Row>(db, 'agent_runs', 'id,agent,error,finished_at', [['status', 'eq', 'failed'], ['finished_at', 'gte', since]]);
  const cards = await readAll<Row>(db, 'agent_runs', 'id,agent,error,updated_at', [['status', 'eq', 'waiting_human'], ['parked_reason', 'eq', 'failed']]);
  const agents = [...new Set([...failed, ...cards].filter(isBlocked).map((r) => String(r.agent)))].sort();
  for (const agent of agents) {
    if (!jobIsOn(agent, env, flags)) continue;
    const finished = await db.select<Row>('agent_runs', {
      columns: 'id,error,finished_at',
      filters: [['agent', 'eq', agent], ['status', 'in', ['succeeded', 'failed', 'skipped', 'cancelled']], ['finished_at', 'gte', since]],
      order: [{ column: 'finished_at', ascending: false }],
      limit: 1,
    });
    const stopped = [...finished, ...cards.filter((r) => r.agent === agent)].map((r): Row => ({ ...r, stopped_at: r.finished_at ?? r.updated_at }));
    const newest = stopped.sort(byTime('stopped_at')).at(-1);
    if (newest && isBlocked(newest)) return { ...newest, agent };
  }
  return null;
}

/** True when the newest completed poll found a Gmail account that refuses its access. Replies share the agent key of the
 *  poller (trigger 'queue') and an interrupted poll has no accounts, hence the filters (as previousAccounts() there). */
async function gmailRefused(db: Db, since: string): Promise<boolean> {
  const [poll] = await db.select<Row>('agent_runs', {
    columns: 'output',
    filters: [['agent', 'eq', POLLER_AGENT], ['trigger', 'eq', 'cron'], ['status', 'eq', 'succeeded'], ['started_at', 'gte', since]],
    order: [{ column: 'started_at', ascending: false }],
    limit: 1,
  });
  const accounts = Object.values((poll?.output as { accounts?: Record<string, { errors?: unknown } | null> } | null | undefined)?.accounts ?? {});
  return accounts.some((a) => Array.isArray(a?.errors) && a.errors.includes('invalid_grant'));
}

/** True when Xometry refused the access the last time it answered; a scan that got no answer does not tell. */
async function xometryRefused(db: Db, since: string): Promise<boolean> {
  const runs = await db.select<Row>('agent_runs', {
    columns: 'output',
    filters: [['agent', 'eq', XOMETRY_AGENT], ['started_at', 'gte', since]],
    order: [{ column: 'started_at', ascending: false }],
    limit: 20,
  });
  const answers = runs.map((r) => (r.output as { auth?: unknown } | null)?.auth).filter((auth) => auth === 'ok' || auth === 'rejected');
  return answers[0] === 'rejected';
}

/** True when the newest Search Console report ended because Google is not connected or wants a new sign-in. */
async function googleRefused(db: Db): Promise<boolean> {
  const [report] = await db.select<Row>('gsc_weekly_reports', { columns: 'state', order: [{ column: 'iso_week', ascending: false }], limit: 1 });
  return report?.state === 'not_connected' || report?.state === 'reconnect_needed';
}

/** What the newest run of the radar lacks. Without company data it picks nobody (radar/store.ts). */
async function radarLacks(db: Db): Promise<string | null> {
  const [run] = await db.select<Row>('agent_runs', {
    columns: 'output', filters: [['agent', 'eq', 'lead_radar'], ['status', 'in', ['succeeded', 'skipped']]], order: [{ column: 'started_at', ascending: false }], limit: 1,
  });
  const o = (run?.output ?? {}) as { state?: unknown; size_open?: unknown; provider?: unknown; sources?: unknown };
  if (o.state === 'no_countries') return 'Enter a country in the switch "Drafts to new companies": the radar for new companies finds nothing until then';
  const offices = (o.sources as Record<string, { state?: unknown }> | undefined)?.design_offices?.state;
  if (offices === 'off') return 'Switch on "Look up companies and score leads": the radar cannot search for design offices without it';
  if (offices === 'no_key') return 'Store the access key of the company data service in Settings, Integrations: the radar cannot search for design offices without it';
  if (Number(o.size_open) > 0 && o.provider === 'off') return 'Switch on "Look up companies and score leads": the radar for new companies picks nobody whose headcount is not known';
  if (Number(o.size_open) > 0 && o.provider === 'no_key') return 'Store the access key of the company data service in Settings, Integrations: the radar for new companies picks nobody whose headcount is not known';
  return null;
}

/** Why the newest finished run of the daily shortlist made no drafts, when only a person can change it. */
async function outreachRefused(db: Db): Promise<string | null> {
  const [run] = await db.select<Row>('agent_runs', {
    columns: 'output', filters: [['agent', 'eq', 'outreach'], ['status', 'in', ['succeeded', 'skipped']]], order: [{ column: 'started_at', ascending: false }], limit: 1,
  });
  const state = String((run?.output as { state?: unknown } | null | undefined)?.state);
  return ['no_countries', 'no_mailbox', 'permission_missing', 'reconnect_needed'].includes(state) ? outreachStateText(state) : null;
}

async function blockedStep(env: OpsEnv, db: Db, flags: FlagState, now: Date, registry: FlagRegistry): Promise<NeedItem | null> {
  const item = (text: string, run?: Row): NeedItem => ({ rule: 'blocked', text, path: run ? `${APPROVALS}?run=${encodeURIComponent(String(run.id))}` : APPROVALS });
  for (const key of Object.keys(registry)) {
    if (!flags.on.has(key)) continue;
    const spec = flagSpec(key, registry);
    const needs = (spec?.needs ?? []).filter((n) => !(n.kind === 'env' && n.worker === 'site'));
    const [first] = await missingNeeds({ needs }, flags.values.get(key) ?? {}, { env, db });
    if (first) return item(`"${spec?.label ?? key}" is switched on, but something is missing. ${first}`);
  }

  const since = new Date(now.getTime() - BLOCKED_LOOKBACK_DAYS * DAY_MS).toISOString();
  const run = await jobWithoutSetting(env, db, flags, since);
  if (run) return item(`The job "${String(run.agent)}" stopped because a setting is missing; the run names it`, run);
  if (jobIsOn(POLLER_AGENT, env, flags) && (await gmailRefused(db, since))) return item('Connect the Gmail account again: customer replies in it are not read until then');
  if (flags.on.has(XOMETRY_FLAG) && (await xometryRefused(db, since))) return item('Renew the access of the Xometry account: its jobs are not read until then');
  if (flags.on.has('agent.gsc_weekly') && (await googleRefused(db))) return { rule: 'blocked', text: 'Press "Connect Google" in Settings, Integrations: the Google search report has no figures until then', path: '/dashboard/settings' };
  // Roadmap WP 8.2: the order went on, but its invoice needs a person who looks at the number.
  const vat = flags.on.has(VAT_FLAG) ? await flaggedOrders(db) : [];
  if (vat.length > 0) return { rule: 'blocked', text: `Look at the VAT number of ${vat.length === 1 ? 'an order' : `${vat.length} orders`} before the invoice: it is wrong or could not be checked`, path: `/dashboard/orders/${vat[0].order_id}` };
  const radar = flags.on.has('agent.lead_radar') ? await radarLacks(db) : null;
  if (radar) return { rule: 'blocked', text: radar, path: '/dashboard/settings' };
  const outreach = flags.on.has('agent.outreach') ? await outreachRefused(db) : null;
  if (outreach) return { rule: 'blocked', text: outreach, path: '/dashboard/settings' };
  const content = flags.values.get(CONTENT_FLAG);
  if (flags.on.has(CONTENT_FLAG) && content && engineSettings({ enabled: true, value: content }).review && (await draftsWaiting(db))) return { rule: 'blocked', text: 'Read the article drafts: five are waiting, and no new article is written until one is published or deleted', path: '/dashboard/blog' };
  return null;
}

export async function collectAdditions(env: OpsEnv, db: Db, w: DigestWindow, now: Date, registry: FlagRegistry = FLAG_REGISTRY): Promise<DigestAdditions> {
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  // The rows of the database, as "Agent switches" shows them: a failed read of the KV mirror would look like "off".
  const rows = (await listFlags(db)).filter((r) => r.tenant_id === tenant);
  const flags: FlagState = { on: new Set(rows.filter((r) => r.enabled).map((r) => r.key)), values: new Map(rows.map((r) => [r.key, r.value ?? {}])) };
  return {
    mail: await collectMail(db, w),
    forms: await collectForms(db, w),
    costs: await collectCosts(db, flags.values, now, tenant, registry),
    site: await siteFindings(env, db, new Date(w.start), new Date(w.end)),
    design_offices: await collectDesignOffices(db, w),
    directories: await collectDirectories(db, w, now),
    replacement: await collectReplacement(db, w),
    ai_visibility: flags.on.has(AI_VISIBILITY_FLAG) ? await collectAiVisibility(db, now) : null,
    suppliers: await collectSuppliers(db, w),
    needs_you: [await oldestApproval(db), await oldestRequest(db, now), await blockedStep(env, db, flags, now, registry)].filter((x): x is NeedItem => x !== null).slice(0, NEEDS_YOU_MAX),
  };
}
