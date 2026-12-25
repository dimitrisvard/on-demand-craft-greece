// The table radar_companies (roadmap WP 10.2): found, sorted out, picked, handed to the shortlist of WP 6.2.
//
//   importFinds()     new rows; a company that a source names again for the same entry changes nothing, unless the
//                     source hands over the rows it knows (fairs): open ones are then brought up to date
//   pickOfWeek()      the best five of an ISO week over all sources: status 'shortlisted'
//   radarCandidates() the picked companies as candidates of outreach (workers/ops/src/outreach/candidates.ts)
//   radarOutcome()    what became of one: 'drafted' or 'dropped'
//                     (exhibitors of a fair come in through radar/fairs.ts, with the same importFinds)
//
// Rules
//   - Nothing here writes to anybody or makes a draft. Whether one is made, and when, is up to outreach: its switch, its
//     countries, its suppression list and its one daily limit (outreach/limit.ts) hold for these companies like for others.
//   - The checks are outreach's own functions (loadSuppression, blocks, fit). They run at the pick and again there.
//   - WEEKLY_PICK is code. It counts what was picked since Monday, so a repeated run adds nothing.
//   - An industry nobody knows does not count against a company here: a contract for goods is the sign.
//   - A headcount nobody knows does: very large groups are left out, and the size in a notice is no proof (Siemens and Thermo
//     Fisher stand there as "sme"). It comes from company data (WP 6.4) or the lead list. While neither can say, the company
//     stays 'new' (reason size_open) and is tried again for 30 days; an answer without a headcount leaves it out.
//   - A company of the lead list is matched by name and country. Its domain is taken only when that is one company: the
//     same name elsewhere is somebody else.
//   - A university (kind, source grants) needs no headcount: 30,000 people say nothing about a workshop that orders parts. It
//     is not looked up, it is there once however many projects it has, and at most UNIVERSITIES_A_WEEK of the five are one.
//   - A source with a window (fairs) is picked and drafted only inside it, however long the row has waited. Its companies in
//     countries without drafts are never picked or looked up, only sorted (is_builder) by company data that is there
//     already: the owner reads that list for his visits.
//   - A place on the shortlist lasts FRESH_DAYS. A company nobody wrote to in that time is closed ('expired') and can come
//     back with a new reason. A company of a lasting source (design_offices) has no other reason to come back with, and a
//     search that finds it again adds nothing: it is never too old, and goes back to 'new' instead of being closed.

import { isRadarSource, type RadarSourceKey } from '../../../shared/src/business/radar';
import { countryKey } from '../../../shared/src/business/fit-score';
import type { CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import type { Db, Filter, Row } from '../db/postgrest';
import { readAll } from '../digest/collect';
import type { CompanyLookup, LookupState } from '../enrichment/companies';
import { PART_BUYING_INDUSTRY } from '../enrichment/score';
import { elsewhere, employeesOf, fit, merge, PROVIDER_STOPPED, type Candidate, type CandidateRef, type Facts, type Limits, type Profile } from '../outreach/candidates';
import { blocks, leadDomain, loadSuppression, nameKey } from '../outreach/suppression';
import { builderSign } from './fair-rules';
import { nameProblem, type Size } from './rules';
import { SOURCES, type Find } from './sources';

export const RADAR_TABLE = 'radar_companies';
export const WEEKLY_PICK = 5;
/** A reason older than this is no reason to write any more. */
export const FRESH_DAYS = 30;
export const UNIVERSITIES_A_WEEK = 2;
const EXPIRED = 'expired';
const DAY_MS = 86_400_000;
/** 24 columns a row at most; D1 takes 100 values a statement. */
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
  kind: string;
  event_name: string | null;
  /** Fairs: builds machines or equipment; null when nobody knows. */
  is_builder: boolean | null;
  company_lead_id: string | null;
  score: number | null;
  status: string;
  status_reason: string | null;
  reason: string | null;
  shortlisted_at: string | null;
  created_at: string;
}

const LASTING = (Object.keys(SOURCES) as RadarSourceKey[]).filter((k) => SOURCES[k].lasting);

const patch = (db: Db, id: string, values: Row) => db.update(RADAR_TABLE, values, { filters: [['id', 'eq', id]] });

/** Companies of a source that wait to be picked in these countries. */
export const waitingOf = async (db: Db, source: RadarSourceKey, countries: readonly string[]): Promise<number> =>
  (await readAll<Row>(db, RADAR_TABLE, 'id', [['status', 'eq', 'new'], ['source', 'eq', source], ['country', 'in', [...countries]]])).length;

export async function importFinds(db: Db, source: RadarSourceKey, finds: readonly Find[], now: Date, existing: ReadonlyMap<string, RadarRow> = new Map()): Promise<{ added: number; completed: number; filtered: number; competitors: number }> {
  if (finds.length === 0) return { added: 0, completed: 0, filtered: 0, competitors: 0 };
  const leads = new Map<string, Row[]>();
  for (const l of await readAll<Row>(db, 'company_leads', 'id,company_name,country,website_url,email', [])) {
    const key = nameKey(l.company_name);
    if (key) leads.set(key, [...(leads.get(key) ?? []), l]);
  }
  const rows = finds.map((f) => {
    const { problem, name_checked, ...values } = f;
    const key = nameKey(f.company_name);
    const same = ((key && leads.get(key)) || []).filter((l) => typeof l.country === 'string' && countryKey(l.country) === f.country);
    const lead = new Set(same.map(leadDomain)).size === 1 ? same[0] : undefined;
    const domain = f.domain ?? (lead ? leadDomain(lead) : null);
    // The words for traders and branches ("transport", "UK") are ordinary ones in the name of a university.
    const why = problem ?? (f.kind === 'university' || name_checked ? null : nameProblem(f.company_name)) ?? (domain ? null : 'no_website');
    return {
      ...values, kind: f.kind ?? 'company', event_name: f.event_name ?? null, is_builder: f.is_builder ?? null, source, domain, website: f.website ?? (domain ? `https://${domain}/` : null), company_lead_id: lead ? String(lead.id) : null,
      status: why ? 'filtered' : 'new', status_reason: why, created_at: now.toISOString(),
    };
  });
  let added = 0;
  let completed = 0;
  let filtered = 0;
  let competitors = 0;
  for (const r of rows) {
    const old = existing.get(r.company_key);
    if (!old || !(old.status === 'new' || (old.status === 'filtered' && old.status_reason === 'no_website'))) continue;
    // A row that waits for its headcount goes on waiting.
    const status_reason = r.status === 'new' && old.status === 'new' ? old.status_reason : r.status_reason;
    const next = { country: r.country, domain: r.domain, website: r.website, title: r.title, company_lead_id: r.company_lead_id, is_builder: r.is_builder, status: r.status, status_reason };
    if (Object.entries(next).every(([k, v]) => (old[k] ?? null) === v)) continue;
    await patch(db, old.id, next);
    completed++;
    if (status_reason === 'competitor') competitors++;
  }
  const fresh = rows.filter((r) => !existing.has(r.company_key));
  for (let i = 0; i < fresh.length; i += ROWS_PER_INSERT) {
    const written = await db.insert(RADAR_TABLE, fresh.slice(i, i + ROWS_PER_INSERT), { onConflict: ['source', 'source_ref', 'company_key'], ignoreDuplicates: true, returning: 'id,status,status_reason' });
    added += written.length;
    filtered += written.filter((w) => w.status === 'filtered').length;
    competitors += written.filter((w) => w.status_reason === 'competitor').length;
  }
  return { added, completed, filtered, competitors };
}

/** From 0 to 100: industry and headcount when they are known, a small or medium company (not "sme", which stands there for groups too), a published value, how new. */
export function radarScore(r: Pick<RadarRow, 'size' | 'value_amount' | 'event_on' | 'published_on'>, f: Facts, now: Date): number {
  const age = (now.getTime() - Date.parse(r.event_on ?? r.published_on ?? '')) / DAY_MS;
  return (f.industry !== null && PART_BUYING_INDUSTRY.test(f.industry) ? 40 : 0) + (f.employees !== null ? 25 : 0) + (r.size === 'small' || r.size === 'medium' ? 15 : 0)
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
  /** Not picked because nobody knows the headcount yet. */
  size_open: number;
  /** 'ok', 'not_needed' or why the company data could not be asked. */
  provider: 'ok' | 'not_needed' | LookupState;
}

/** The rows of the lead list that belong to these companies. */
async function matchedLeads(db: Db, rows: readonly RadarRow[]): Promise<Map<string, Row>> {
  if (!rows.some((r) => r.company_lead_id)) return new Map();
  return new Map((await readAll<Row>(db, 'company_leads', 'id,website_url,email,employee_count', [])).map((l) => [String(l.id), l]));
}
const otherDomain = (leads: ReadonlyMap<string, Row>, r: RadarRow): string | null => {
  const lead = leads.get(String(r.company_lead_id));
  return lead ? leadDomain(lead) : null;
};

export async function pickOfWeek(db: Db, o: { sources: readonly RadarSourceKey[]; limits: Limits; now: Date; max_lookups: number; lookup: (domain: string) => Promise<CompanyLookup> }): Promise<Picked> {
  const { now, limits } = o;
  const out: Picked = { shortlisted: 0, left_out: 0, lookups: 0, size_open: 0, provider: 'not_needed' };
  const old = now.getTime() - FRESH_DAYS * DAY_MS;
  const over: [Filter, Filter] = [['status', 'eq', 'shortlisted'], ['shortlisted_at', 'lt', new Date(old).toISOString()]];
  await db.update(RADAR_TABLE, { status: 'new', status_reason: null, score: null, reason: null, shortlisted_at: null }, { filters: [...over, ['source', 'in', LASTING]] });
  await db.update(RADAR_TABLE, { status: 'dropped', status_reason: EXPIRED }, { filters: over });
  const done = await db.select(RADAR_TABLE, { columns: 'id,kind', filters: [['shortlisted_at', 'gte', monday(now)]], limit: WEEKLY_PICK });
  const doneUniversities = done.filter((r) => r.kind === 'university').length;
  const room = WEEKLY_PICK - done.length;
  if (room <= 0 || o.sources.length === 0) return out;
  const suppressed = await loadSuppression(db);
  const known = new Set((await readAll<Row>(db, 'outreach_prospects', 'id,domain', [])).map((r) => String(r.domain)));
  const taken = new Map((await readAll<Row>(db, RADAR_TABLE, 'id,domain,status,status_reason', [['status', 'in', ['shortlisted', 'drafted', 'dropped']]]))
    .filter((r) => r.status_reason !== EXPIRED).map((r) => [String(r.domain), r.status === 'shortlisted' ? 'on_shortlist' : 'known']));
  const answers = new Map((await readAll<Profile>(db, 'company_profiles', 'id,domain,status,industry,employees,country,expires_at', [])).filter((p) => Date.parse(p.expires_at) > now.getTime()).map((p) => [p.domain, p]));
  const rows = await readAll<RadarRow>(db, RADAR_TABLE, '*', [['status', 'eq', 'new'], ['source', 'in', [...o.sources]]]);
  const leads = await matchedLeads(db, rows);
  const leave = async (r: RadarRow, why: string): Promise<void> => {
    await patch(db, r.id, { status: 'filtered', status_reason: why, ...(why === 'not_builder' ? { is_builder: false } : {}) });
    out.left_out++;
  };
  const open: Array<{ r: RadarRow; domain: string; facts: Facts; score: number }> = [];
  for (const r of rows) {
    const source = SOURCES[r.source as RadarSourceKey];
    if (source.window) {
      const state = source.window(r, now);
      if (!limits.countries.includes(r.country)) {
        const industry = (r.domain && answers.get(r.domain)?.industry) || null;
        const is_builder = industry === null ? r.is_builder : builderSign(r, industry);
        if (is_builder !== r.is_builder) await patch(db, r.id, { is_builder, ...(is_builder === false ? { status: 'filtered', status_reason: 'not_builder' } : {}) });
        continue;
      }
      if (state === 'early') continue;
      if (state === 'late') {
        await leave(r, 'fair_late');
        continue;
      }
    }
    if (!source.window && !source.lasting && Date.parse(r.created_at) < old) await leave(r, 'too_old');
    else if (!r.domain) await leave(r, 'no_website');
    // Not for good: the list of countries can grow within the 30 days.
    else if (limits.countries.includes(r.country)) {
      const other = otherDomain(leads, r);
      const why = known.has(r.domain) || (other && known.has(other)) ? 'known' : taken.get(r.domain) ?? blocks(suppressed, { domain: r.domain, other_domain: other, company_name: r.company_name });
      if (why) {
        await leave(r, why);
        continue;
      }
      const listed: Facts = { industry: null, employees: employeesOf(leads.get(String(r.company_lead_id))?.employee_count) };
      const answer = answers.get(r.domain);
      const facts = answer ? merge(listed, answer) : listed;
      open.push({ r, domain: r.domain, facts, score: radarScore(r, facts, now) });
    }
  }
  const best = (a: { r: RadarRow; score: number }, b: { r: RadarRow; score: number }) => b.score - a.score || Number(b.r.value_amount ?? 0) - Number(a.r.value_amount ?? 0) || (a.r.id < b.r.id ? -1 : 1);
  const good: typeof open = [];
  const universities: typeof open = [];
  let stopped = false;
  const domains = new Set<string>();
  for (const c of open.sort(best)) {
    // Twice what is needed is looked at, so that the known facts decide the order.
    if (good.length >= room * 2) break;
    if (domains.has(c.domain)) continue;
    domains.add(c.domain);
    if (c.r.kind === 'university') {
      universities.push(c);
      continue;
    }
    const belongs = (): boolean => SOURCES[c.r.source as RadarSourceKey].keep?.(c.r, c.facts.industry) ?? true;
    let company: { industry: string | null; employees: number | null; country: string | null } | null = answers.get(c.domain) ?? null;
    let answered = company !== null;
    if (!answered && !stopped && out.lookups < o.max_lookups) {
      const a = await o.lookup(c.domain);
      stopped = PROVIDER_STOPPED.includes(a.state);
      out.provider = stopped ? a.state : 'ok';
      if (!stopped) out.lookups++;
      answered = !stopped && a.state !== 'error';
      company = a.company;
      if (company) {
        c.facts = merge(c.facts, company);
        c.score = radarScore(c.r, c.facts, now);
      }
    }
    const state = fit(c.facts, limits);
    if (elsewhere(company?.country, limits)) await leave(c.r, 'country');
    else if (state === 'size' || state === 'industry') await leave(c.r, state);
    else if (answered && !belongs()) await leave(c.r, 'not_builder');
    else if (belongs() && c.facts.employees !== null) good.push(c);
    else if (answered) await leave(c.r, 'size_unknown');
    else {
      out.size_open++;
      if (c.r.status_reason !== 'size_open') await patch(db, c.r.id, { status_reason: 'size_open' });
    }
  }
  const chosen = [...good, ...universities.sort(best).slice(0, Math.max(0, UNIVERSITIES_A_WEEK - doneUniversities))];
  for (const c of chosen.sort(best).slice(0, room)) {
    await patch(db, c.r.id, { status: 'shortlisted', status_reason: null, score: c.score, shortlisted_at: now.toISOString(), reason: SOURCES[c.r.source as RadarSourceKey].reason(c.r), ...(SOURCES[c.r.source as RadarSourceKey].keep ? { is_builder: true } : {}) });
    out.shortlisted++;
  }
  return out;
}

/** Picked companies whose reason is still fresh, best first. With domains: not a step result (refsOf in outreach/candidates.ts). */
export async function radarCandidates(db: Db, o: { sources: readonly RadarSourceKey[]; limits: Limits; now: Date }): Promise<Candidate[]> {
  if (o.sources.length === 0) return [];
  const rows = await readAll<RadarRow>(db, RADAR_TABLE, 'id,source,domain,country,company_name,company_lead_id,score,shortlisted_at,event_on', [
    ['status', 'eq', 'shortlisted'], ['source', 'in', [...o.sources]], ['shortlisted_at', 'gte', new Date(o.now.getTime() - FRESH_DAYS * DAY_MS).toISOString()],
  ]);
  const suppressed = await loadSuppression(db);
  const leads = await matchedLeads(db, rows);
  return rows
    .filter((r) => (SOURCES[r.source as RadarSourceKey].window?.(r, o.now) ?? 'open') === 'open')
    .filter((r) => r.domain && o.limits.countries.includes(r.country) && !blocks(suppressed, { domain: r.domain, other_domain: otherDomain(leads, r), company_name: r.company_name }))
    .map((r) => ({ lead_id: r.company_lead_id, radar_id: r.id, domain: String(r.domain), country: r.country, facts: { industry: null, employees: null }, score: Number(r.score ?? 0), like_customer: false, asked: true }))
    .sort((a, b) => b.score - a.score || (a.domain < b.domain ? -1 : 1));
}

/** The domains of picked companies by their id, for readCandidates() of outreach. */
export async function radarDomains(db: Db, refs: readonly CandidateRef[]): Promise<Map<string, string>> {
  const ids = refs.flatMap((c) => c.radar_id ?? []);
  if (ids.length === 0) return new Map();
  return new Map((await readAll<Row>(db, RADAR_TABLE, 'id,domain', [['id', 'in', ids]])).flatMap((r) => (r.domain ? [[String(r.id), String(r.domain)] as const] : [])));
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
