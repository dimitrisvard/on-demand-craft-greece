// PostgREST lookups for gate decisions. Two identities:
//   service  the service key (names SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY): RFQ, customer, partner and
//            marketing rows the gate reads on the caller's behalf
//   user     the caller's own JWT with the anon key (names SUPABASE_URL, SUPABASE_ANON_KEY): ownership is decided
//            by the database's row-level security and my_rfq_ids(), never by code here
// A file key is checked once more against its RFQ with the storage read rule (fpathMatches, the FPATH clauses of the
// data plane), on RFQ ids and numbers read with the service key.
// Every lookup answers 'unavailable' when the database could not be asked (network, timeout, 5xx).

import { filterValue, restRequest, rowsOf, type RestInit, type RestResult } from '../../../shared/src/auth/postgrest';
import { partnerPartFiles, type StoredPartFile } from '../../../shared/src/business/partner-files';
import { fpathMatches, type FpathRfq } from '../../../shared/src/storage/compat/buckets';
import type { Env } from '../env';

export const SERVICE_NAMES = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'] as const;
export const USER_DB_NAMES = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'] as const;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const RFQ_NUMBER_RE = /^RFQ-\d{8}-\d+$/;

// Every text form PostgreSQL's uuid input accepts: upper- or lower-case hex digits, optional braces around the
// whole value, and at most one hyphen after any group of four digits.
const UUID_INPUT_RE = /^(?:\{([0-9a-f]{4}(?:-?[0-9a-f]{4}){7})\}|([0-9a-f]{4}(?:-?[0-9a-f]{4}){7}))$/i;

/** The value as the database stores a uuid (lower-case 8-4-4-4-12), or null when the database would refuse it. */
export function canonicalUuid(value: string): string | null {
  const match = UUID_INPUT_RE.exec(value);
  if (!match) return null;
  const hex = (match[1] ?? match[2]).replace(/-/g, '').toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type Unavailable = 'unavailable';

export function serviceRest(env: Env, pathAndQuery: string, init?: RestInit, timeoutMs?: number): Promise<RestResult> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  return restRequest({ supabaseUrl: env.SUPABASE_URL, apiKey: key, bearer: key, timeoutMs }, pathAndQuery, init);
}

export function userRest(env: Env, userJwt: string, pathAndQuery: string, init?: RestInit): Promise<RestResult> {
  return restRequest({ supabaseUrl: env.SUPABASE_URL, apiKey: env.SUPABASE_ANON_KEY, bearer: userJwt }, pathAndQuery, init);
}

function field(row: unknown, name: string): unknown {
  return row && typeof row === 'object' ? (row as Record<string, unknown>)[name] : undefined;
}

export interface RfqRow {
  id: string;
  customerId: string | null;
  createdAt: string | null;
}

/** The RFQ with this number, or null when there is none (or the lookup is refused). */
export async function rfqByNumber(env: Env, rfqNumber: string): Promise<RfqRow | null | Unavailable> {
  const result = await serviceRest(env, `rfqs?select=id,customer_id,created_at&rfq_number=eq.${filterValue(rfqNumber)}&limit=1`);
  if (result.kind === 'unavailable') return 'unavailable';
  const row = rowsOf(result)[0];
  const id = field(row, 'id');
  if (typeof id !== 'string') return null;
  const customerId = field(row, 'customer_id');
  const createdAt = field(row, 'created_at');
  return { id, customerId: typeof customerId === 'string' ? customerId : null, createdAt: typeof createdAt === 'string' ? createdAt : null };
}

/** E-mail address of a customer row. */
export async function customerEmailById(env: Env, customerId: string | null): Promise<string | null | Unavailable> {
  if (!customerId || !UUID_RE.test(customerId)) return null;
  const result = await serviceRest(env, `customers?select=email&id=eq.${customerId}&limit=1`);
  if (result.kind === 'unavailable') return 'unavailable';
  const email = field(rowsOf(result)[0], 'email');
  return typeof email === 'string' && email ? email : null;
}

/** E-mail address of the customer the RFQ with this number belongs to. */
export async function rfqCustomerEmail(env: Env, rfqNumber: string): Promise<string | null | Unavailable> {
  const rfq = await rfqByNumber(env, rfqNumber);
  if (rfq === 'unavailable') return rfq;
  if (!rfq) return null;
  return customerEmailById(env, rfq.customerId);
}

/** Same address, compared case-insensitively. */
export function sameAddress(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** RFQ ids the caller owns as a customer (my_rfq_ids() with the caller's JWT). */
export async function myRfqIds(env: Env, userJwt: string): Promise<Set<string> | Unavailable> {
  const result = await userRest(env, userJwt, 'rpc/my_rfq_ids', { method: 'POST', body: {} });
  if (result.kind === 'unavailable') return 'unavailable';
  const ids = new Set<string>();
  for (const item of rowsOf(result)) {
    // A set-returning function of a scalar type may arrive as bare values or as one-column rows.
    const value = typeof item === 'string' ? item : field(item, 'my_rfq_ids');
    if (typeof value === 'string') ids.add(value.toLowerCase());
  }
  return ids;
}

/** At most this many rfq_files rows with one file_path are read per decision; rows beyond them count as absent. */
export const RFQ_FILE_ROWS_READ = 100;

/** id and rfq_number of the rows of an ok answer; null for a refused or unreadable answer. */
function fpathRfqsOf(result: RestResult): FpathRfq[] | null {
  if (result.kind !== 'ok' || !Array.isArray(result.body)) return null;
  const out: FpathRfq[] = [];
  for (const row of result.body) {
    const id = field(row, 'id');
    const number = field(row, 'rfq_number');
    if (typeof id === 'string') out.push({ id, rfq_number: typeof number === 'string' ? number : null });
  }
  return out;
}

/**
 * The RFQs as whose file the caller may read the object at `key`, none when it may not: an rfq_files row with this
 * file_path is visible to the caller under row-level security, AND `key` belongs to that row's RFQ under the storage read rule
 * (`fpathMatches`: the key starts with the RFQ's id or number and stays under it; the id counts only while no other
 * RFQ carries it as its number, the number only while no other RFQ carries it or has it as its id). The RFQs are
 * read with the service key (id and number only), as stored at the time of the read. A prefix can only be the
 * key's first segment, so the RFQs compared with are those whose number is that segment (in any letter case when it
 * has the form of an id) and the one whose id it is. A refused lookup answers none.
 */
async function rfqsOfFile(env: Env, userJwt: string, key: string): Promise<string[] | Unavailable> {
  const files = await userRest(env, userJwt, `rfq_files?select=rfq_id,file_path&file_path=eq.${filterValue(key)}&limit=${RFQ_FILE_ROWS_READ}`);
  if (files.kind === 'unavailable') return 'unavailable';
  const rfqIds = [...new Set(rowsOf(files)
    .filter((row) => field(row, 'file_path') === key)
    .map((row) => field(row, 'rfq_id'))
    .filter((id): id is string => typeof id === 'string' && UUID_RE.test(id)))];
  if (rfqIds.length === 0) return [];

  const ownResult = await serviceRest(env, `rfqs?select=id,rfq_number&id=in.(${rfqIds.join(',')})`);
  if (ownResult.kind === 'unavailable') return 'unavailable';
  const own = (fpathRfqsOf(ownResult) ?? []).filter((q) => rfqIds.includes(q.id));
  const segment = key.split('/')[0];
  if (!own.some((q) => q.id === segment || q.rfq_number === segment)) return [];

  // A segment in the form of an id (hex digits and '-', so a literal ilike pattern) is compared in any letter case.
  const lookups = UUID_RE.test(segment)
    ? [
      serviceRest(env, `rfqs?select=id,rfq_number&rfq_number=ilike.${filterValue(segment)}`),
      serviceRest(env, `rfqs?select=id,rfq_number&id=eq.${segment.toLowerCase()}`),
    ]
    : [serviceRest(env, `rfqs?select=id,rfq_number&rfq_number=eq.${filterValue(segment)}`)];
  const answers = await Promise.all(lookups);
  if (answers.some((a) => a.kind === 'unavailable')) return 'unavailable';
  const holders: FpathRfq[] = [];
  for (const answer of answers) {
    const rows = fpathRfqsOf(answer);
    if (rows === null) return [];
    holders.push(...rows);
  }
  return own.filter((q) => fpathMatches(key, q, holders)).map((q) => q.id);
}

/** Whether the caller may read the object at `key` as a file of an RFQ (rfqsOfFile). */
export async function rfqFileVisible(env: Env, userJwt: string, key: string): Promise<boolean | Unavailable> {
  const rfqIds = await rfqsOfFile(env, userJwt, key);
  return rfqIds === 'unavailable' ? rfqIds : rfqIds.length > 0;
}

/**
 * The same for a production partner. Of an order it sees it may read only the files its order page gives
 * (partnerPartFiles): those of the parts, and no flat pattern our own nesting once stored. The rows are read with the
 * service key, because the rule needs every file of the RFQ. An RFQ the account sent itself as a customer is not limited.
 */
export async function partnerFileVisible(env: Env, userJwt: string, key: string): Promise<boolean | Unavailable> {
  const rfqIds = await rfqsOfFile(env, userJwt, key);
  if (rfqIds === 'unavailable') return rfqIds;
  if (rfqIds.length === 0) return false;
  const ids = rfqIds.join(',');
  const [mine, rfqs, files] = await Promise.all([
    myRfqIds(env, userJwt),
    serviceRest(env, `rfqs?select=id,parts_details&id=in.(${ids})`),
    serviceRest(env, `rfq_files?select=id,rfq_id,part_id,file_name,file_path,file_type,source&rfq_id=in.(${ids})`),
  ]);
  if (mine === 'unavailable' || rfqs.kind === 'unavailable' || files.kind === 'unavailable') return 'unavailable';
  if (rfqIds.some((id) => mine.has(id.toLowerCase()))) return true;
  return rowsOf(rfqs).some((rfq) => {
    const stored = rowsOf(files).filter((f) => field(f, 'rfq_id') === field(rfq, 'id')) as StoredPartFile[];
    return partnerPartFiles(stored, field(rfq, 'parts_details')).some((f) => f.file.file_path === key);
  });
}

/** Whether an active production partner has exactly this e-mail address. */
export async function activePartnerEmail(env: Env, email: string): Promise<boolean | Unavailable> {
  const result = await serviceRest(env, `production_partners?select=id&active=eq.true&email=eq.${filterValue(email)}&limit=1`);
  if (result.kind === 'unavailable') return 'unavailable';
  return rowsOf(result).length > 0;
}
