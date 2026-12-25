// The table radar_companies (roadmap WP 10.2): found, sorted out, picked, handed to the shortlist of WP 6.2.
//
//   importFinds()     new rows; a company that a source names again for the same entry changes nothing
//   pickOfWeek()      the best five of an ISO week over all sources: status 'shortlisted'
//   radarCandidates() the picked companies as candidates of outreach (workers/ops/src/outreach/candidates.ts)
//   radarOutcome()    what became of one: 'drafted' or 'dropped'
//
// Rules
//   - Nothing here writes to anybody or makes a draft. Whether one is made, and when, is up to outreach: its switch, its
//     countries, its suppression list and its one daily limit (outreach/limit.ts) hold for these companies like for others.
//   - The checks are outreach's own functions (loadSuppression, blocks, fit). They run at the pick and again there.
//   - WEEKLY_PICK is code. It counts what was picked since Monday, so a repeated run adds nothing.
//   - An industry nobody knows does not count against a company here: a contract for goods is the sign. A size nobody knows
//     does not either, unless the source says "large" (250 people and more).

import { isRadarSource, type RadarSourceKey } from '../../../shared/src/business/radar';
import type { CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import type { Db, Row } from '../db/postgrest';
import { readAll } from '../digest/collect';
import type { CompanyLookup } from '../enrichment/companies';
import { PART_BUYING_INDUSTRY } from '../enrichment/score';
import { elsewhere, fit, PROVIDER_STOPPED, type Candidate, type Facts, type Limits } from '../outreach/candidates';
import { blocks, leadDomain, loadSuppression, nameKey } from '../outreach/suppression';
import { nameProblem, type Size } from './rules';
import { SOURCES, type Find } from './sources';

export const RADAR_TABLE = 'radar_companies';
export const WEEKLY_PICK = 5;
/** A reason older than this is no reason to write any more. */
export const FRESH_DAYS = 30;
const DAY_MS = 86_400_000;
/** 21 columns a row; D1 takes 100 values a statement. */
const ROWS_PER_INSERT = 4;

export interface RadarRow extends Row {
  id: string;
  source: string;
  source_ref: string;
  source_url: string | null;
  company_name: string;
  company_key: string;
  country: string;
  website: string | null;
  domain: string | null;
  what: Partial<Record<CustomerLanguage, string>>;
  title: string | null;
  place: string | null;
  event_on: string | null;
  published_on: string | null;
  value_amount: number | string | null;
  value_currency: string | null;
  size: Size | null;
  company_lead_id: string | null;
  score: number | null;
  status: string;
  status_reason: string | null;
  reason: string | null;
  shortlisted_at: string | null;
  created_at: string;
}

const patch = (db: Db, id: string, values: Row) => db.update(RADAR_TABLE, values, { filters: [['id', 'eq', id]] });

export async function importFinds(db: Db, source: RadarSourceKey, finds: readonly Find[], now: Date): Promise<{ added: number; filtered: number }> {
  if (finds.length === 0) return { added: 0, filtered: 0 };
  const leads = new Map<string, Row>();
  for (const l of await readAll<Row>(db, 'company_leads', 'id,company_name,website_url,email', [])) {
    const key = nameKey(l.company_name);
    if (key && !leads.has(key)) leads.set(key, l);
  }
  const rows = finds.map((f) => {
    const { problem, ...values } = f;
    const key = nameKey(f.company_name);
    const lead = key ? leads.get(key) : undefined;
    const domain = f.domain ?? (lead ? leadDomain(lead) : null);
    const why = problem ?? nameProblem(f.company_name) ?? (domain ? null : 'no_website');
    return {
      ...values, source, domain, website: f.website ?? (domain ? `https://${domain}/` : null), company_lead_id: lead ? String(lead.id) : null,
      status: why ? 'filtered' : 'new', status_reason: why, created_at: now.toISOString(),
    };
  });
  let added = 0;
  let filtered = 0;
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    const written = await db.insert(RADAR_TABLE, rows.slice(i, i + ROWS_PER_INSERT), { onConflict: ['source', 'source_ref', 'company_key'], ignoreDuplicates: true, returning: 'id,status' });
    added += written.length;
    filtered += written.filter((w) => w.status === 'filtered').length;
  }
  return { added, filtered };
}

/** From 0 to 100: industry and headcount when they are known, a small or medium company, a published value, how new. */
export function radarScore(r: Pick<RadarRow, 'size' | 'value_amount' | 'event_on' | 'published_on'>, f: Facts, now: Date): number {
  const age = (now.getTime() - Date.parse(r.event_on ?? r.published_on ?? '')) / DAY_MS;
  return (f.industry !== null && PART_BUYING_INDUSTRY.test(f.industry) ? 40 : 0) + (f.employees !== null ? 25 : 0) + (r.size === 'small' || r.size === 'medium' || r.size === 'sme' ? 15 : 0)
    + (r.value_amount !== null ? 10 : 0) + (age <= 31 ? 10 : 0);
}

const monday = (now: Date): string => {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS).toISOString();
};

export interface Picked {
  shortlisted: number;
  left_out: number;
  lookups: number;
}

export async function pickOfWeek(db: Db, o: { sources: readonly RadarSourceKey[]; limits: Limits; now: Date; max_lookups: number; lookup: (domain: string) => Promise<CompanyLookup> }): Promise<Picked> {
  const { now, limits } = o;
  const out: Picked = { shortlisted: 0, left_out: 0, lookups: 0 };
  const done = await db.select(RADAR_TABLE, { columns: 'id', filters: [['shortlisted_at', 'gte', monday(now)]], limit: WEEKLY_PICK });
  const room = WEEKLY_PICK - done.length;
  if (room <= 0 || o.sources.length === 0) return out;
  const suppressed = await loadSuppression(db);
  const known = new Set((await readAll<Row>(db, 'outreach_prospects', 'id,domain', [])).map((r) => String(r.domain)));
  const taken = new Set((await readAll<Row>(db, RADAR_TABLE, 'id,domain', [['status', 'in', ['shortlisted', 'drafted', 'dropped']]])).map((r) => String(r.domain)));
  const rows = await readAll<RadarRow>(db, RADAR_TABLE, '*', [['status', 'eq', 'new'], ['source', 'in', [...o.sources]]]);
  const old = now.getTime() - FRESH_DAYS * DAY_MS;
  const leave = async (r: RadarRow, why: string): Promise<void> => {
    await patch(db, r.id, { status: 'filtered', status_reason: why });
    out.left_out++;
  };
  const open: Array<{ r: RadarRow; domain: string; facts: Facts; score: number }> = [];
  for (const r of rows) {
    if (Date.parse(r.created_at) < old) await leave(r, 'too_old');
    else if (!r.domain) await leave(r, 'no_website');
    // Not for good: the list of countries can grow within the 30 days.
    else if (limits.countries.includes(r.country)) {
      const why = known.has(r.domain) || taken.has(r.domain) ? 'known' : blocks(suppressed, { domain: r.domain, company_name: r.company_name });
      if (why) await leave(r, why);
      else open.push({ r, domain: r.domain, facts: { industry: null, employees: null }, score: radarScore(r, { industry: null, employees: null }, now) });
    }
  }
  const best = (a: { r: RadarRow; score: number }, b: { r: RadarRow; score: number }) => b.score - a.score || Number(b.r.value_amount ?? 0) - Number(a.r.value_amount ?? 0) || (a.r.id < b.r.id ? -1 : 1);
  const good: typeof open = [];
  let stopped = false;
  const domains = new Set<string>();
  for (const c of open.sort(best)) {
    // Twice what is needed is looked at, so that the known facts decide the order.
    if (good.length >= room * 2) break;
    if (domains.has(c.domain)) continue;
    domains.add(c.domain);
    if (!stopped && out.lookups < o.max_lookups) {
      const a = await o.lookup(c.domain);
      if (PROVIDER_STOPPED.includes(a.state)) stopped = true;
      else out.lookups++;
      if (a.company) {
        if (elsewhere(a.company.country, limits)) {
          await leave(c.r, 'country');
          continue;
        }
        c.facts = { industry: a.company.industry, employees: a.company.employees };
        c.score = radarScore(c.r, c.facts, now);
      }
    }
    const state = fit(c.facts, limits);
    if (state === 'size' || state === 'industry') await leave(c.r, state);
    else if (c.r.size === 'large' && c.facts.employees === null) await leave(c.r, 'large');
    else good.push(c);
  }
  for (const c of good.sort(best).slice(0, room)) {
    await patch(db, c.r.id, { status: 'shortlisted', score: c.score, shortlisted_at: now.toISOString(), reason: SOURCES[c.r.source as RadarSourceKey].reason(c.r) });
    out.shortlisted++;
  }
  return out;
}

/** Picked companies whose reason is still fresh, best first. Ids, domains and codes only: part of a step result. */
export async function radarCandidates(db: Db, o: { sources: readonly RadarSourceKey[]; limits: Limits; now: Date }): Promise<Candidate[]> {
  if (o.sources.length === 0) return [];
  const rows = await readAll<RadarRow>(db, RADAR_TABLE, 'id,domain,country,company_name,company_lead_id,score,shortlisted_at', [
    ['status', 'eq', 'shortlisted'], ['source', 'in', [...o.sources]], ['shortlisted_at', 'gte', new Date(o.now.getTime() - FRESH_DAYS * DAY_MS).toISOString()],
  ]);
  const suppressed = await loadSuppression(db);
  return rows
    .filter((r) => r.domain && o.limits.countries.includes(r.country) && !blocks(suppressed, { domain: r.domain, company_name: r.company_name }))
    .map((r) => ({ lead_id: r.company_lead_id, radar_id: r.id, domain: String(r.domain), country: r.country, facts: { industry: null, employees: null }, score: Number(r.score ?? 0), like_customer: false, asked: true }))
    .sort((a, b) => b.score - a.score || (a.domain < b.domain ? -1 : 1));
}

export async function radarRow(db: Db, id: string): Promise<RadarRow | null> {
  const [r] = await db.select<RadarRow>(RADAR_TABLE, { filters: [['id', 'eq', id]], limit: 1 });
  return r ?? null;
}

/** The sentence for the mail, or null when the source has none for this row. */
export const radarSentence = (r: RadarRow, l: CustomerLanguage): string | null => (isRadarSource(r.source) ? SOURCES[r.source].sentence(r, l) : null);

/** Outcomes that say nothing about the company: it stays on the shortlist and is tried again. */
const AGAIN = ['limit', 'unavailable', 'no_mailbox', 'permission_missing', 'reconnect_needed', 'google_unavailable'];
export async function radarOutcome(db: Db, id: string, outcome: string): Promise<void> {
  if (AGAIN.includes(outcome)) return;
  await db.update(RADAR_TABLE, outcome === 'drafted' ? { status: 'drafted', status_reason: null } : { status: 'dropped', status_reason: outcome }, { filters: [['id', 'eq', id], ['status', 'eq', 'shortlisted']] });
}
