// Apollo's company look-up by domain (roadmap WP 6.4). Only src/enrichment/companies.ts calls it (search.ts uses answerState): that file holds the flag,
// the cache and the caps.
//
//   GET https://api.apollo.io/api/v1/organizations/enrich?domain=<domain>, header x-api-key
//
// Rules
//   - The registrable domain is the only thing about a lead that leaves: no name, address, message or lead id.
//   - Never throws. An answer becomes a state; no text of the provider is logged or stored, only the company fields below.
//   - One attempt, at most TIMEOUT_MS. A redirect is not followed.
//   - The fields are data of a third party: cleaned to one short line, the website to http(s) and its host.
//
// Checked on 24 December 2026 in docs.apollo.io (organization-enrichment, status-codes, rate-limits): 200 with
// `organization`, 401 key, 403 plan or scope, 422 parameter, 429 with retry-after in seconds (absent when Apollo itself is
// overloaded), 500. One credit per company found, none when nothing is found. Assumptions, because the pages do not say
// it: an unknown domain answers 200 without an organization, and used-up credits answer 402 or a 4xx that names credits.

export const APOLLO_ENRICH_URL = 'https://api.apollo.io/api/v1/organizations/enrich';
export const TIMEOUT_MS = 8_000;

/** Company data only. */
export interface CompanyFields {
  name: string | null;
  website: string | null;
  industry: string | null;
  employees: number | null;
  country: string | null;
}

export type ProviderAnswer =
  | { state: 'found'; company: CompanyFields }
  | { state: 'not_found' }
  /** The key or the plan was refused. */
  | { state: 'refused' }
  | { state: 'no_credit' }
  | { state: 'rate_limited'; retry_after_s: number | null }
  /** passing: another attempt can help (no answer, a fault on their side). */
  | { state: 'error'; passing: boolean };

function line(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = v.slice(0, 1_000).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]+/g, ' ').replace(/ +/g, ' ').trim();
  return s === '' ? null : s.slice(0, max).trim();
}

function website(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 500) return null;
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? `${u.protocol}//${u.hostname}` : null;
  } catch {
    return null;
  }
}

/** The fields we keep, or null when the answer holds no company. */
export function companyFields(body: unknown): CompanyFields | null {
  const org = (body as { organization?: unknown } | null)?.organization;
  if (typeof org !== 'object' || org === null || Array.isArray(org)) return null;
  const o = org as Record<string, unknown>;
  const n = o.estimated_num_employees;
  const company: CompanyFields = {
    name: line(o.name, 160),
    website: website(o.website_url),
    industry: line(o.industry, 80),
    employees: typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null,
    country: line(o.country, 60),
  };
  return company.name === null && company.industry === null && company.employees === null ? null : company;
}

function retryAfter(v: string | null): number | null {
  return v !== null && /^\d{1,7}$/.test(v.trim()) ? Number(v) : null;
}

export type RefusedAnswer = Exclude<ProviderAnswer, { state: 'found' | 'not_found' }>;

/** What an answer other than 200 means; also for the search (search.ts). */
export async function answerState(res: Response): Promise<RefusedAnswer> {
  if (res.status === 429) {
    const after = retryAfter(res.headers.get('retry-after'));
    await res.body?.cancel().catch(() => undefined);
    return { state: 'rate_limited', retry_after_s: after };
  }
  if (res.status >= 500) {
    await res.body?.cancel().catch(() => undefined);
    return { state: 'error', passing: true };
  }
  const text = (await res.text()).slice(0, 4_000);
  if (res.status === 402 || /credit/i.test(text)) return { state: 'no_credit' };
  return res.status === 401 || res.status === 403 ? { state: 'refused' } : { state: 'error', passing: false };
}

export async function apolloCompany(key: string, domain: string, fetchImpl: typeof fetch = (i, init) => fetch(i, init)): Promise<ProviderAnswer> {
  try {
    const res = await fetchImpl(`${APOLLO_ENRICH_URL}?domain=${encodeURIComponent(domain)}`, {
      headers: { 'x-api-key': key, accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 200) {
      const body: unknown = await res.json();
      if (typeof body !== 'object' || body === null) return { state: 'error', passing: false };
      const company = companyFields(body);
      return company ? { state: 'found', company } : { state: 'not_found' };
    }
    return await answerState(res);
  } catch {
    return { state: 'error', passing: true };
  }
}
