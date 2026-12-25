// Which companies are worth a first mail (roadmap WP 6.2). Fixed rules, no model.
//
//   storedCandidates()   companies of the lead list (company_leads) in the allowed countries that nobody has written to,
//                        best first: those whose stored facts already fit, then those that need a look-up. Facts of an
//                        earlier look-up (company_profiles) count as stored: a company that turned out not to fit leaves the
//                        list, and nobody is asked about twice while that answer is valid
//   refsOf()             what of them may stand in a step result: ids, codes and numbers (PLAN rule 12)
//   readCandidates()     the companies of such a list, read again from the tables inside the step that needs them
//   checkCandidates()    completes them with lookupCompany() (WP 6.4) and keeps the ones that fit
//
// Rules
//   - Fits = the industry makes physical products (PART_BUYING_INDUSTRY of the lead score) and the size is inside the
//     limits. A size nobody knows does not count against a company; an industry nobody knows does.
//   - Like customers who ordered: an industry that a customer with an order has comes first, then the points of the lead
//     score for size and industry.
//   - Companies the radar picked (radar/store.ts) come first; their size and industry were checked there. An industry nobody
//     knows does not count against them: what they won is the sign.
//   - Order, points and "asked before" are those of the first reading, so a repeated check asks about the same companies; an
//     answer it has already paid for lies in company_profiles.
//   - The data provider can only look up a known domain, so it adds facts, not companies. Look-ups are capped twice: here a
//     run, and by the daily and monthly caps of agent.enrichment. Once it cannot answer (off, no key, refused, a cap)
//     nothing more is asked, the run says so, and the stored facts decide.

import { companyDomain } from '../../../shared/src/business/company-domain';
import { countryKey } from '../../../shared/src/business/fit-score';
import type { Db, Row } from '../db/postgrest';
import { readAll } from '../digest/collect';
import { type CompanyLookup, type LookupState } from '../enrichment/companies';
import { NO_FACTS, PART_BUYING_INDUSTRY, scoreFacts } from '../enrichment/score';
import { blocks, leadDomain, loadSuppression } from './suppression';

export const CANDIDATE_SOURCE = 'company_leads';
const LIST_MAX = 60;

export interface Limits {
  countries: readonly string[];
  employees_min: number;
  employees_max: number;
}

export interface Facts {
  industry: string | null;
  employees: number | null;
}

/** The lower end of "51-200", "1,000+" or "200 employees". */
export function employeesOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  const m = typeof v === 'string' ? /\d{1,3}(?:[.,' ]\d{3})+|\d+/.exec(v) : null;
  const n = m ? Number(m[0].replace(/\D/g, '')) : 0;
  return n > 0 ? n : null;
}

const words = (v: unknown): string => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : typeof v === 'string' ? v : '');

export function fit(f: Facts, l: Limits): 'fits' | 'industry_unknown' | 'industry' | 'size' {
  if (f.employees !== null && (f.employees < l.employees_min || f.employees > l.employees_max)) return 'size';
  if (f.industry === null) return 'industry_unknown';
  return PART_BUYING_INDUSTRY.test(f.industry) ? 'fits' : 'industry';
}

/** Ids, codes and numbers only: stands in step results. A result of an older version may hold more fields; nobody reads them. */
export interface CandidateRef {
  /** null: a company of the radar that is not in the lead list. */
  lead_id: string | null;
  /** Set for a company the radar picked (radar_companies, roadmap WP 10.2): it was looked up there and comes first. */
  radar_id?: string;
  country: string;
  score: number;
  /** An industry of a customer who ordered. */
  like_customer: boolean;
  /** Looked up before, with an answer that is still valid: another question would bring the same one. */
  asked: boolean;
}

export interface Candidate extends CandidateRef {
  domain: string;
  facts: Facts;
}

export const refsOf = (list: readonly CandidateRef[]): CandidateRef[] =>
  list.map((c) => ({ lead_id: c.lead_id, ...(c.radar_id === undefined ? {} : { radar_id: c.radar_id }), country: c.country, score: c.score, like_customer: c.like_customer, asked: c.asked }));

export interface Profile extends Row {
  domain: string;
  status: string;
  industry: string | null;
  employees: number | null;
  country: string | null;
  expires_at: string;
}

/** Industries of customers with an order, as far as their company was looked up. */
async function customerIndustries(db: Db, profiles: readonly Profile[]): Promise<string[]> {
  const ordered = new Set((await readAll<Row>(db, 'orders', 'id,customer_id', [])).map((o) => String(o.customer_id)));
  const domains = new Set((await readAll<Row>(db, 'customers', 'id,email', [])).filter((c) => ordered.has(String(c.id))).map((c) => companyDomain(c.email)));
  return [...new Set(profiles.filter((p) => p.status === 'found' && p.industry && domains.has(p.domain)).map((p) => String(p.industry).toLowerCase()))];
}

const rate = (f: Facts, like: readonly string[]) => ({
  score: scoreFacts({ ...NO_FACTS, employees: f.employees, industry: f.industry }).score ?? 0,
  like_customer: f.industry !== null && like.some((i) => (f.industry as string).toLowerCase().includes(i)),
});
const best = (a: Candidate, b: Candidate): number => Number(b.radar_id !== undefined) - Number(a.radar_id !== undefined) || Number(b.like_customer) - Number(a.like_customer) || b.score - a.score || (a.domain < b.domain ? -1 : 1);

/** What the provider knows replaces the stored facts: its industry has one name in one language. */
export const merge = (stored: Facts, p: { industry: string | null; employees: number | null }): Facts => ({ industry: p.industry ?? stored.industry, employees: p.employees ?? stored.employees });
export const elsewhere = (country: string | null | undefined, l: Limits): boolean => Boolean(country) && !l.countries.includes(countryKey(country as string));

/** Tags of a directory are in any language: only a hit says something, a miss is "not known". */
function listedFacts(r: Row): Facts {
  const tags = `${words(r.industry_tags)}, ${words(r.products_services)}`;
  return { industry: PART_BUYING_INDUSTRY.test(tags) ? tags.slice(0, 200) : null, employees: employeesOf(r.employee_count) };
}

export interface Stored {
  list: Candidate[];
  in_countries: number;
  /** Industries of customers with an order, for checkCandidates(). */
  like: string[];
}

/** With domains and facts: not a step result (refsOf). */
export async function storedCandidates(db: Db, l: Limits, now: Date): Promise<Stored> {
  const allowed = new Set(l.countries);
  const rows = await readAll<Row>(db, 'company_leads', 'id,company_name,country,website_url,email,employee_count,industry_tags,products_services', [['outreach_status', 'in', ['new', 'email_found']]]);
  const known = new Set((await readAll<Row>(db, 'outreach_prospects', 'id,domain', [])).map((r) => String(r.domain)));
  const suppressed = await loadSuppression(db);
  const profiles = await readAll<Profile>(db, 'company_profiles', 'id,domain,status,industry,employees,country,expires_at', []);
  const like = await customerIndustries(db, profiles);
  const answers = new Map(profiles.filter((p) => Date.parse(p.expires_at) > now.getTime()).map((p) => [p.domain, p]));
  const ready = new Map<string, Candidate>();
  const open = new Map<string, Candidate>();
  let inCountries = 0;
  for (const r of rows) {
    const country = typeof r.country === 'string' ? countryKey(r.country) : '';
    const domain = leadDomain(r);
    if (!allowed.has(country) || !domain) continue;
    inCountries++;
    if (known.has(domain) || ready.has(domain) || open.has(domain)) continue;
    if (blocks(suppressed, { domain, company_name: String(r.company_name ?? '') })) continue;
    const listed = listedFacts(r);
    const answer = answers.get(domain);
    if (answer && elsewhere(answer.country, l)) continue;
    const facts = answer ? merge(listed, answer) : listed;
    const state = fit(facts, l);
    if (state !== 'fits' && (answer || state !== 'industry_unknown')) continue;
    (state === 'fits' ? ready : open).set(domain, { lead_id: String(r.id), domain, country, facts, ...rate(facts, like), asked: answer !== undefined });
  }
  const list = [...[...ready.values()].sort(best), ...[...open.values()].sort(best)].slice(0, LIST_MAX);
  return { list, in_countries: inCountries, like };
}

/** The companies behind the references, in the same order; one that is gone since is left out. radar: radarDomains(). */
export async function readCandidates(db: Db, refs: readonly CandidateRef[], radar: ReadonlyMap<string, string>): Promise<Pick<Stored, 'list' | 'like'>> {
  const ids = refs.flatMap((c) => (c.radar_id === undefined && c.lead_id ? [c.lead_id] : []));
  const rows = ids.length ? await readAll<Row>(db, 'company_leads', 'id,website_url,email,employee_count,industry_tags,products_services', [['id', 'in', ids]]) : [];
  const leads = new Map(rows.map((r) => [String(r.id), r]));
  const profiles = await readAll<Profile>(db, 'company_profiles', 'id,domain,status,industry,employees,country,expires_at', []);
  const answers = new Map(profiles.map((p) => [p.domain, p]));
  const list = refs.flatMap((c): Candidate[] => {
    const [ref] = refsOf([c]);
    if (c.radar_id !== undefined) {
      const domain = radar.get(c.radar_id);
      return domain ? [{ ...ref, domain, facts: { industry: null, employees: null } }] : [];
    }
    const lead = leads.get(String(c.lead_id));
    const domain = lead ? leadDomain(lead) : null;
    if (!lead || !domain) return [];
    // An answer that came in since the first reading is left to the look-up: it finds it in the cache.
    const answer = c.asked ? answers.get(domain) : undefined;
    return [{ ...ref, domain, facts: answer ? merge(listedFacts(lead), answer) : listedFacts(lead) }];
  });
  return { list, like: await customerIndustries(db, profiles) };
}

/** States after which the next question would get the same answer. */
export const PROVIDER_STOPPED: readonly LookupState[] = ['off', 'no_key', 'paused', 'capped', 'refused', 'no_credit', 'rate_limited', 'unavailable'];

export interface Checked {
  list: Candidate[];
  lookups: number;
  /** 'ok', 'not_needed' or why the provider could not be asked. */
  provider: 'ok' | 'not_needed' | LookupState;
}

export async function checkCandidates({ list, like }: Pick<Stored, 'list' | 'like'>, l: Limits, o: { wanted: number; max_lookups: number; lookup: (domain: string) => Promise<CompanyLookup> }): Promise<Checked> {
  const out: Candidate[] = [];
  let lookups = 0;
  let provider: Checked['provider'] = 'not_needed';
  let stopped = false;
  for (const c of list) {
    if (out.length >= o.wanted) break;
    let next = c;
    if (!c.asked && (c.facts.industry === null || c.facts.employees === null) && !stopped && lookups < o.max_lookups) {
      const r = await o.lookup(c.domain);
      if (PROVIDER_STOPPED.includes(r.state)) {
        stopped = true;
        provider = r.state;
      } else {
        lookups++;
        provider = 'ok';
        if (elsewhere(r.company?.country, l)) continue;
        if (r.company) {
          const facts = merge(c.facts, r.company);
          next = { ...c, facts, ...rate(facts, like) };
        }
      }
    }
    if (next.radar_id !== undefined || fit(next.facts, l) === 'fits') out.push(next);
  }
  return { list: out.sort(best), lookups, provider };
}
