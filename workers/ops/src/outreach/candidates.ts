// Which companies are worth a first mail (roadmap WP 6.2). Fixed rules, no model.
//
//   storedCandidates()   companies of the lead list (company_leads) in the allowed countries that nobody has written to,
//                        best first: those whose stored facts already fit, then those that need a look-up
//   checkCandidates()    completes them with lookupCompany() (WP 6.4) and keeps the ones that fit
//
// Rules
//   - Fits = the industry makes physical products (PART_BUYING_INDUSTRY of the lead score) and the size is inside the
//     limits. A size nobody knows does not count against a company; an industry nobody knows does.
//   - Like customers who ordered: an industry that a customer with an order has comes first, then the points of the lead
//     score for size and industry.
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

export interface Candidate {
  lead_id: string;
  domain: string;
  country: string;
  facts: Facts;
  score: number;
  /** An industry of a customer who ordered. */
  like_customer: boolean;
}

/** Industries of customers with an order, as far as their company was looked up. */
async function customerIndustries(db: Db): Promise<Set<string>> {
  const ordered = new Set((await readAll<Row>(db, 'orders', 'id,customer_id', [])).map((o) => String(o.customer_id)));
  const domains = new Set((await readAll<Row>(db, 'customers', 'id,email', [])).filter((c) => ordered.has(String(c.id))).map((c) => companyDomain(c.email)));
  const profiles = await db.select<{ domain: string; industry: string | null }>('company_profiles', { columns: 'domain,industry', filters: [['status', 'eq', 'found']], limit: 1000 });
  return new Set(profiles.filter((p) => p.industry && domains.has(p.domain)).map((p) => String(p.industry).toLowerCase()));
}

const rate = (f: Facts, like: ReadonlySet<string>) => ({
  score: scoreFacts({ ...NO_FACTS, employees: f.employees, industry: f.industry }).score ?? 0,
  like_customer: f.industry !== null && [...like].some((i) => (f.industry as string).toLowerCase().includes(i)),
});
const best = (a: Candidate, b: Candidate): number => Number(b.like_customer) - Number(a.like_customer) || b.score - a.score || (a.domain < b.domain ? -1 : 1);

/** Ids, domains and business facts only: this is a step result. */
export async function storedCandidates(db: Db, l: Limits): Promise<{ list: Candidate[]; in_countries: number }> {
  const allowed = new Set(l.countries);
  const rows = await readAll<Row>(db, 'company_leads', 'id,company_name,country,website_url,email,employee_count,industry_tags,products_services', [['outreach_status', 'in', ['new', 'email_found']]]);
  const known = new Set((await readAll<Row>(db, 'outreach_prospects', 'id,domain', [])).map((r) => String(r.domain)));
  const suppressed = await loadSuppression(db);
  const like = await customerIndustries(db);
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
    // Tags of a directory are in any language: only a hit says something, a miss is "not known".
    const tags = `${words(r.industry_tags)}, ${words(r.products_services)}`;
    const facts: Facts = { industry: PART_BUYING_INDUSTRY.test(tags) ? tags.slice(0, 200) : null, employees: employeesOf(r.employee_count) };
    const state = fit(facts, l);
    if (state === 'size') continue;
    (state === 'fits' ? ready : open).set(domain, { lead_id: String(r.id), domain, country, facts, ...rate(facts, like) });
  }
  const list = [...[...ready.values()].sort(best), ...[...open.values()].sort(best)].slice(0, LIST_MAX);
  return { list, in_countries: inCountries };
}

/** States after which the next question would get the same answer. */
const STOPPED: readonly LookupState[] = ['off', 'no_key', 'paused', 'capped', 'refused', 'no_credit', 'rate_limited', 'unavailable'];

export interface Checked {
  list: Candidate[];
  lookups: number;
  /** 'ok', 'not_needed' or why the provider could not be asked. */
  provider: 'ok' | 'not_needed' | LookupState;
}

export async function checkCandidates(list: readonly Candidate[], l: Limits, o: { wanted: number; max_lookups: number; lookup: (domain: string) => Promise<CompanyLookup> }): Promise<Checked> {
  const out: Candidate[] = [];
  let lookups = 0;
  let provider: Checked['provider'] = 'not_needed';
  let stopped = false;
  for (const c of list) {
    if (out.length >= o.wanted) break;
    let next = c;
    if ((c.facts.industry === null || c.facts.employees === null) && !stopped && lookups < o.max_lookups) {
      const r = await o.lookup(c.domain);
      if (STOPPED.includes(r.state)) {
        stopped = true;
        provider = r.state;
      } else {
        lookups++;
        provider = 'ok';
        if (r.company?.country && !l.countries.includes(countryKey(r.company.country))) continue;
        if (r.company) {
          // Where both know something, the provider's industry has one name in one language.
          const facts: Facts = { industry: r.company.industry ?? c.facts.industry, employees: r.company.employees ?? c.facts.employees };
          next = { ...c, facts, score: scoreFacts({ ...NO_FACTS, ...facts }).score ?? 0 };
        }
      }
    }
    if (fit(next.facts, l) === 'fits') out.push(next);
  }
  return { list: out.sort(best), lookups, provider };
}
