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
//
// "Needs you": fixed rules, no model; at most one item per rule, so at most three, always in this order
//   1 approval  the oldest run that waits for a decision (it has a card with a live token; a parked run has none)
//   2 request   the oldest request of the last REQUEST_LOOKBACK_DAYS days in status draft or received that nobody quoted
//               (wasQuoted: status and prices, an e-mailed quote, a quote_sent event). Older ones are left out: one
//               forgotten request would hide every new one.
//   3 blocked   the first of these facts, each of which only a person can change:
//                 a flag that is on while something it needs is missing (flags/needs.ts, order of the flag list);
//                 a job whose newest finished run of the last BLOCKED_LOOKBACK_DAYS days ended with config_missing;
//                 the newest run of the mail reader says that a Gmail account refuses its access;
//                 the newest run of the Xometry reader says that the account refuses its access
//
// Rules
//   - The result is a step result: figures, ids, dates and fixed sentences. No name, address or text of a customer;
//     the title of a card and the parts of a request are read or compared here and stay here.
//   - Needs that only microns-site can answer (worker 'site') are skipped: this Worker does not know them.

import { flagSpec, FLAG_REGISTRY, monthlyCapCents, type FlagRegistry } from '../../../shared/src/flags/registry';
import { DEFAULT_TENANT_ID } from '../agents/flags';
import { flagSpend, monthSpend } from '../agents/monthly-cap';
import { wasQuoted } from '../business/row-events';
import { FORM_ERRORS_TABLE, QUOTE_FORM } from '../data-plane/form-errors';
import type { Db, Filter, Row } from '../db/postgrest';
import { listFlags } from '../db/repos/feature-flags';
import type { OpsEnv } from '../env';
import { missingNeeds } from '../flags/needs';
import { siteFindings, type SiteFindingsSummary } from '../site-findings/repair';
import { readAll, type DigestWindow } from './collect';

const DAY_MS = 86_400_000;
export const REQUEST_LOOKBACK_DAYS = 60;
export const BLOCKED_LOOKBACK_DAYS = 7;
export const NEEDS_YOU_MAX = 3;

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

// ----- needs you -----

async function oldestApproval(db: Db): Promise<NeedItem | null> {
  const waiting = await readAll<Row>(db, 'agent_runs', 'id,agent,started_at,approval_token_sha256', [['status', 'eq', 'waiting_human']]);
  const run = waiting.filter((r) => typeof r.approval_token_sha256 === 'string').sort(byTime('started_at'))[0];
  if (!run) return null;
  const [full] = await db.select<Row>('agent_runs', { columns: 'output', filters: [['id', 'eq', String(run.id)]], limit: 1 });
  const kind = String((full?.output as { card_kind?: unknown } | null | undefined)?.card_kind);
  const what = Object.prototype.hasOwnProperty.call(CARD_WORDS, kind) ? CARD_WORDS[kind] : String(run.agent);
  return { rule: 'approval', text: `Decide about ${what}: the oldest open approval, from ${minutes(run.started_at)}`, path: `${APPROVALS}?run=${encodeURIComponent(String(run.id))}` };
}

async function oldestRequest(db: Db, now: Date): Promise<NeedItem | null> {
  const since = new Date(now.getTime() - REQUEST_LOOKBACK_DAYS * DAY_MS).toISOString();
  const rows = await readAll<Row>(db, 'rfqs', 'id,rfq_number,status,created_at', [['status', 'in', ['draft', 'received']], ['created_at', 'gte', since]]);
  for (const r of rows.sort(byTime('created_at'))) {
    const id = String(r.id);
    // Only 'received' needs the prices to tell (business/quoted.ts).
    const [row] = r.status === 'received' ? await db.select<Row>('rfqs', { columns: 'status,parts_details', filters: [['id', 'eq', id]], limit: 1 }) : [r];
    if (!row || (await wasQuoted(db, id, row))) continue;
    const number = typeof r.rfq_number === 'string' && /^[A-Z]{3}-\d{8}-\d+$/.test(r.rfq_number) ? ` ${r.rfq_number}` : '';
    return { rule: 'request', text: `Answer request${number}: the oldest one without a quote, from ${minutes(r.created_at)}`, path: `/dashboard/requests/${encodeURIComponent(id)}` };
  }
  return null;
}

/** The newest finished run of an agent since `since`. */
async function newestRun(db: Db, agent: string, since: Filter): Promise<Row | null> {
  const rows = await db.select<Row>('agent_runs', {
    columns: 'id,status,error,output,started_at',
    filters: [['agent', 'eq', agent], ['status', 'in', ['succeeded', 'failed', 'skipped', 'cancelled']], since],
    order: [{ column: 'started_at', ascending: false }],
    limit: 1,
  });
  return rows[0] ?? null;
}

interface FlagState {
  on: ReadonlySet<string>;
  values: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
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

  const since: Filter = ['started_at', 'gte', new Date(now.getTime() - BLOCKED_LOOKBACK_DAYS * DAY_MS).toISOString()];
  const failed = await readAll<Row>(db, 'agent_runs', 'id,agent,error', [['status', 'eq', 'failed'], since]);
  const agents = [...new Set(failed.filter((r) => /\bconfig_missing\b/.test(String(r.error))).map((r) => String(r.agent)))].sort();
  for (const agent of agents) {
    const run = await newestRun(db, agent, since);
    if (run && /\bconfig_missing\b/.test(String(run.error))) return item(`The job "${agent}" stopped because a setting is missing; the run names it`, run);
  }

  const mail = await newestRun(db, 'quote.reply_poller', since);
  const accounts = Object.values((mail?.output as { accounts?: Record<string, { errors?: unknown } | null> } | null | undefined)?.accounts ?? {});
  if (accounts.some((a) => Array.isArray(a?.errors) && a.errors.includes('invalid_grant'))) return item('Connect the Gmail account again: customer replies in it are not read until then');

  const xometry = await newestRun(db, 'growth.xometry', since);
  if ((xometry?.output as { auth?: unknown } | null | undefined)?.auth === 'rejected') return item('Renew the access of the Xometry account: its jobs are not read until then');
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
    needs_you: [await oldestApproval(db), await oldestRequest(db, now), await blockedStep(env, db, flags, now, registry)].filter((x): x is NeedItem => x !== null).slice(0, NEEDS_YOU_MAX),
  };
}
