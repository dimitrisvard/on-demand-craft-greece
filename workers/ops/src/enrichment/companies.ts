// lookupCompany(): what we know about the company behind a domain (roadmap WP 6.4). The only way to the data provider for
// jobs; WP 6.2 and WP 10.2 use it with their own `purpose`.
//
//   lookupCompany(env, { db }, { domain, purpose })   { state, company, retry_after_s? }
//
// Order: flag agent.enrichment, domain, lists of domains nobody looks up, partners, cache, key, pause, cap, request.
//
// Rules
//   - Flag off: 'off', no database read and no request. The staff button "Apollo" of the e-mail marketing page is older
//     and has its own route (api/marketing.js).
//   - Never throws and never waits longer than the provider's TIMEOUT_MS plus the database. Call it only after the fact:
//     in a queue consumer, a Workflow step or a scheduled job, never while a visitor, a chat or a call waits.
//   - Cache: table company_profiles, one row per domain, CACHE_DAYS, "nothing found" included. Any other state is not
//     cached, because it says something about the provider and nothing about the company.
//   - Caps: value.max_per_day and value.max_per_month (UTC). The row in company_lookups is written before the request and
//     counted together with the others, so parallel jobs can stop early but never go over. A request that failed counts too.
//     A field that is missing or not a number means the default; 0 means no request.
//   - After a refusal or used-up credits no request goes out for PAUSE_MS.
//   - Whatever cannot be read (partners, cache, counts) ends without a request ('unavailable').

import { companyDomain, domainKind, registrableDomain, type DomainKind } from '../../../shared/src/business/company-domain';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import { readAll } from '../digest/collect';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { apolloCompany, type CompanyFields, type ProviderAnswer } from './apollo';

export const ENRICHMENT_FLAG = 'agent.enrichment' as const;
export const CACHE_DAYS = 90;
export const PAUSE_MS = 60 * 60_000;
export const DEFAULT_PER_DAY = 20;
export const DEFAULT_PER_MONTH = 200;
/** Largest cap that counts (the settings of the flag allow no more). */
export const CAP_LIMIT = 900;
const DAY_MS = 86_400_000;

export type LookupPurpose = 'lead' | 'prospecting';

export type LookupState =
  | 'found' | 'not_found'
  /** Not looked up: the switch, no usable domain, the kind of domain. */
  | 'off' | 'no_domain' | Exclude<DomainKind, 'company'> | 'partner'
  /** Not asked now: a cap, no key, the pause after a refusal, our own database. */
  | 'capped' | 'no_key' | 'paused' | 'unavailable'
  /** Asked, without an answer about the company. */
  | 'refused' | 'no_credit' | 'rate_limited' | 'error';

export interface CompanyLookup {
  state: LookupState;
  /** Set only when state is 'found'. */
  company: CompanyFields | null;
  /** Another attempt later can help. */
  again: boolean;
  retry_after_s?: number;
}

export interface LookupDeps {
  db: Db;
  fetch?: typeof fetch;
  now?: () => Date;
}

const nothing = (state: LookupState, again = false): CompanyLookup => ({ state, company: null, again });

export function cap(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), CAP_LIMIT) : fallback;
}

async function isPartner(db: Db, domain: string): Promise<boolean> {
  const rows = await readAll<{ id: string; email: string | null }>(db, 'production_partners', 'id,email', []);
  return rows.some((r) => companyDomain(r.email) === domain);
}

async function cached(db: Db, domain: string, now: Date): Promise<CompanyLookup | null> {
  const [row] = await db.select('company_profiles', { filters: [['domain', 'eq', domain]], limit: 1 });
  if (!row || !(Date.parse(String(row.expires_at)) > now.getTime())) return null;
  if (row.status !== 'found') return nothing('not_found');
  const { name, website, industry, employees, country } = row as unknown as CompanyFields;
  return { state: 'found', company: { name, website, industry, employees, country }, again: false };
}

/** The key an admin stored under Settings, Integrations, as api/marketing.js reads it, else the secret. */
async function apiKey(env: OpsEnv, db: Db): Promise<string> {
  const [row] = await db.select('app_settings', { columns: 'value', filters: [['key', 'eq', 'apollo_api_key']], limit: 1 });
  const own = typeof row?.value === 'string' ? row.value.trim() : '';
  return own || (env.APOLLO_API_KEY ?? '').trim();
}

/** The id of the row that counts for this request, or null when a cap is reached. */
async function reserve(db: Db, purpose: LookupPurpose, value: Readonly<Record<string, unknown>>, now: Date): Promise<string | null> {
  const day = now.toISOString().slice(0, 10);
  const limits = [
    [`${day}T00:00:00.000Z`, cap(value.max_per_day, DEFAULT_PER_DAY)],
    [`${day.slice(0, 7)}-01T00:00:00.000Z`, cap(value.max_per_month, DEFAULT_PER_MONTH)],
  ] as const;
  const over = async (extra: number): Promise<boolean> => {
    for (const [from, max] of limits) {
      const rows = await db.select('company_lookups', { columns: 'id', filters: [['counted', 'eq', true], ['created_at', 'gte', from]], limit: max + 1 });
      if (rows.length + extra > max) return true;
    }
    return false;
  };
  if (await over(1)) return null;
  const id = crypto.randomUUID();
  await db.insert('company_lookups', { id, provider: 'apollo', purpose, outcome: 'started', counted: true, created_at: now.toISOString() });
  if (!(await over(0))) return id;
  await db.update('company_lookups', { counted: false, outcome: 'capped' }, { filters: [['id', 'eq', id]] });
  return null;
}

async function store(db: Db, id: string, domain: string, a: ProviderAnswer, now: Date): Promise<void> {
  try {
    await db.update('company_lookups', { outcome: a.state }, { filters: [['id', 'eq', id]] });
    if (a.state !== 'found' && a.state !== 'not_found') return;
    const none: CompanyFields = { name: null, website: null, industry: null, employees: null, country: null };
    const row = {
      domain, status: a.state, ...(a.state === 'found' ? a.company : none), source: 'apollo',
      fetched_at: now.toISOString(), expires_at: new Date(now.getTime() + CACHE_DAYS * DAY_MS).toISOString(),
    };
    await db.insert('company_profiles', row, { onConflict: ['domain'], ignoreDuplicates: false });
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'company look-up not stored', { outcome: a.state }));
  }
}

async function look(env: OpsEnv, d: LookupDeps, q: { domain: string | null; purpose: LookupPurpose }): Promise<CompanyLookup> {
  const flag = await readFlag(env, ENRICHMENT_FLAG);
  if (!flag.enabled) return nothing('off');
  const domain = registrableDomain(q.domain);
  if (!domain) return nothing('no_domain');
  const kind = domainKind(domain);
  if (kind !== 'company') return nothing(kind);
  const now = d.now?.() ?? new Date();
  if (await isPartner(d.db, domain)) return nothing('partner');
  const known = await cached(d.db, domain, now);
  if (known) return known;
  const key = await apiKey(env, d.db);
  if (!key) return nothing('no_key');
  const refused = await d.db.select('company_lookups', {
    columns: 'id', filters: [['outcome', 'in', ['refused', 'no_credit']], ['created_at', 'gte', new Date(now.getTime() - PAUSE_MS).toISOString()]], limit: 1,
  });
  if (refused.length > 0) return nothing('paused');
  const id = await reserve(d.db, q.purpose, flag.value, now);
  if (!id) return nothing('capped');
  const a = await apolloCompany(key, domain, d.fetch);
  await store(d.db, id, domain, a, now);
  switch (a.state) {
    case 'found':
      return { state: 'found', company: a.company, again: false };
    case 'rate_limited':
      return { ...nothing('rate_limited', true), ...(a.retry_after_s === null ? {} : { retry_after_s: a.retry_after_s }) };
    case 'error':
      return nothing('error', a.passing);
    default:
      return nothing(a.state);
  }
}

export async function lookupCompany(env: OpsEnv, d: LookupDeps, q: { domain: string | null; purpose: LookupPurpose }): Promise<CompanyLookup> {
  let r: CompanyLookup;
  try {
    r = await look(env, d, q);
  } catch {
    r = nothing('unavailable', true);
  }
  if (r.state !== 'off') console.log(formatLogLine(LOG_PREFIX, 'company look-up', { purpose: q.purpose, state: r.state }));
  return r;
}
