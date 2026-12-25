// searchCompanies(): companies of an industry in one country, from the data provider's search (roadmap WP 10.8; the radar
// source design_offices). One page per call, and one page is one credit.
//
//   POST https://api.apollo.io/api/v1/mixed_companies/search?organization_industries[]=…&organization_locations[]=…
//        &organization_num_employees_ranges[]=20,500&page=1&per_page=25, header x-api-key
//
// Rules
//   - The gates of lookupCompany() (companies.ts), in the same order: flag agent.enrichment, key, pause after a refusal, and
//     the caps a day and a month, counted before the request together with every other look-up.
//   - Never throws. Country, industry and size leave, nothing about us, a lead or a customer.
//   - Only name and website of a company come back out. Persons, phone numbers and everything else of the answer is dropped here.
//
// Checked on 25 December 2026 in docs.apollo.io (organization-search, pricing): parameters as above, at most 100 a page, one
// credit a page, `organizations[]` with name, website_url and primary_domain, `pagination`. The answer names neither
// country nor headcount, so the filter is all we know until a company is looked up. Assumption, because no page lists them:
// the names of the industries are those of the enrichment answer, in small letters. Never called with a real key so far.

import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { answerState, TIMEOUT_MS, type RefusedAnswer } from './apollo';
import { ENRICHMENT_FLAG, isPaused, reserve, type LookupDeps } from './companies';
import { apolloKey } from './key';

export const APOLLO_SEARCH_URL = 'https://api.apollo.io/api/v1/mixed_companies/search';

export interface CompanySearch {
  /** Two letters. */
  country: string;
  industries: readonly string[];
  employees: { min: number; max: number };
  page: number;
  per_page: number;
}
/** 'shadow': the radar tries its sources without paying (lead-radar.ts). */
export type SearchState = 'ok' | 'shadow' | 'off' | 'no_key' | 'paused' | 'capped' | 'unavailable' | RefusedAnswer['state'];
export interface SearchAnswer {
  state: SearchState;
  companies: Array<{ name: string; website: string | null }>;
}
export type SearchCompanies = (q: CompanySearch) => Promise<SearchAnswer>;

const none = (state: SearchState): SearchAnswer => ({ state, companies: [] });

function companiesOf(body: unknown): SearchAnswer['companies'] | null {
  const list = (body as { organizations?: unknown } | null)?.organizations;
  if (!Array.isArray(list)) return null;
  return list.slice(0, 100).flatMap((o: unknown) => {
    const { name, website_url, primary_domain } = (typeof o === 'object' && o !== null ? o : {}) as Record<string, unknown>;
    const website = [website_url, primary_domain].find((v): v is string => typeof v === 'string' && v !== '' && v.length <= 300) ?? null;
    return typeof name === 'string' && name.trim() !== '' ? [{ name: name.slice(0, 300), website }] : [];
  });
}

async function ask(key: string, q: CompanySearch, fetchImpl: typeof fetch): Promise<SearchAnswer> {
  const url = new URL(APOLLO_SEARCH_URL);
  for (const i of q.industries) url.searchParams.append('organization_industries[]', i);
  url.searchParams.append('organization_locations[]', (new Intl.DisplayNames(['en'], { type: 'region' }).of(q.country) ?? q.country).toLowerCase());
  url.searchParams.append('organization_num_employees_ranges[]', `${q.employees.min},${q.employees.max}`);
  url.searchParams.set('page', String(q.page));
  url.searchParams.set('per_page', String(q.per_page));
  try {
    const res = await fetchImpl(url.href, { method: 'POST', headers: { 'x-api-key': key, accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status !== 200) return none((await answerState(res)).state);
    const companies = companiesOf(await res.json());
    return companies ? { state: 'ok', companies } : none('error');
  } catch {
    return none('error');
  }
}

export async function searchCompanies(env: OpsEnv, d: LookupDeps, q: CompanySearch): Promise<SearchAnswer> {
  let r: SearchAnswer;
  try {
    const flag = await readFlag(env, ENRICHMENT_FLAG);
    if (!flag.enabled) return none('off');
    const now = d.now?.() ?? new Date();
    const key = await apolloKey(env, d.db);
    if (!key) r = none('no_key');
    else if (await isPaused(d.db, now)) r = none('paused');
    else {
      const id = await reserve(d.db, 'prospecting', flag.value, now);
      r = id ? await ask(key, q, d.fetch ?? ((i, init) => fetch(i, init))) : none('capped');
      if (id) await d.db.update('company_lookups', { outcome: r.state === 'ok' ? 'found' : r.state }, { filters: [['id', 'eq', id]] });
    }
  } catch {
    r = none('unavailable');
  }
  console.log(formatLogLine(LOG_PREFIX, 'company search', { state: r.state, companies: r.companies.length }));
  return r;
}
