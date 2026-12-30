// Bucket registry and the per-bucket access rules of the storage surface (PHASE7_SPEC.md §4.10.1, D7-10).
//
// The registry is fixed: four named buckets plus one `tenant-<slug>` bucket per tenant the caller may see (the
// tenants rows its principal may select under §4.6.2: active tenants for everyone; every tenant for super_admin and
// the service principal; its own tenants for a tenant admin), so an inactive tenant is as hidden on /storage/v1 as on
// /rest/v1. Bucket-admin calls never change the registry. The rules are default deny: the service principal may do
// everything; every other principal only what its row below allows; the anonymous principal never writes.
//
//   bucket          public GET  read (download, sign)          list                 upload / overwrite        delete
//   rfq-files       no          staff; the RFQ's own rows (*)   staff                staff                     staff
//   quote-files     no          staff                           staff                staff                     staff
//   documents       no          staff                           staff                staff                     staff
//   sitemaps        yes         anyone                          staff                service                   service
//   tenant-<slug>   yes         anyone                          super_admin, tenant  super_admin, tenant       super_admin
//                                                                admin of the tenant  admin; logo/, favicon/
//
// (*) a signed-in user may download or sign an object whose path equals the file_path of an rfq_files row that the
// user may select and that starts with the id or the number of that row's RFQ (`fpathMatches`, the FPATH rule of
// §4.6.1, checked again here with the same clauses: a number prefix counts only while that number belongs to the RFQ
// alone, and an id prefix only while no other RFQ carries that id as its number, so both are checked against the RFQs
// as stored at the time of the read). A production partner reads of another customer's RFQ only the files its order page
// gives (business/partner-files.ts). `engineStorageDeps` is the one implementation of these lookups on the engine.

import { partnerPartFiles, type StoredPartFile } from '../../business/partner-files';
import type { DataEngine } from '../../data/engine';
import type { AuthContext, Condition, Logic, ReadQuery, SelectItem } from '../../data/types';

export interface BucketRule {
  id: string;
  public: boolean;
  maxBytes: number;
  mimeTypes: readonly string[] | null;
  pathPrefixes: readonly string[] | null;
  tenantSlug: string | null;
}

export type StorageAction = 'read' | 'list' | 'upload' | 'overwrite' | 'delete';

/**
 * The lookups `storageAllowed` makes for the principal of the request (`engineStorageDeps` builds them on the engine).
 * Every implementation must keep both conditions of `rfqFileVisible`: a visible row alone is not enough, because a
 * row may carry a path that belongs to another RFQ.
 */
export interface StorageDeps {
  /**
   * True only when the principal may select an rfq_files row (§4.6.2) whose file_path equals `path` exactly AND
   * `fpathMatches(path, <that row's RFQ>, <every RFQ that carries that RFQ's number or has it as its id, and every RFQ
   * whose number is that RFQ's id>)` holds (the FPATH rule of §4.6.1, including the clauses that a number prefix counts
   * only while the number belongs to that RFQ alone and an id prefix only while no other RFQ carries the id as its
   * number); false otherwise.
   */
  rfqFileVisible(path: string): Promise<boolean>;
  /** The id of the tenant with this slug when the principal may see that tenant (its bucket exists), else null. */
  tenantIdOfSlug(slug: string): Promise<string | null>;
}

const MIB = 1024 * 1024;

/** Prefix of the per-tenant buckets. */
export const TENANT_BUCKET_PREFIX = 'tenant-';

/** Types a tenant bucket accepts (logos and favicons). */
export const TENANT_IMAGE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/svg+xml',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
];

/** A tenant slug that can name a bucket: one DNS label in lower case. */
const TENANT_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const FIXED_BUCKETS: readonly BucketRule[] = [
  { id: 'rfq-files', public: false, maxBytes: 50 * MIB, mimeTypes: null, pathPrefixes: null, tenantSlug: null },
  { id: 'quote-files', public: false, maxBytes: 50 * MIB, mimeTypes: null, pathPrefixes: null, tenantSlug: null },
  { id: 'documents', public: false, maxBytes: 10 * MIB, mimeTypes: null, pathPrefixes: null, tenantSlug: null },
  { id: 'sitemaps', public: true, maxBytes: 10 * MIB, mimeTypes: ['application/xml', 'text/xml'], pathPrefixes: null, tenantSlug: null },
];

/** `created_at` / `updated_at` of the registry rows (fixed rows, not stored anywhere). */
export const BUCKET_REGISTRY_TIMESTAMP = '2026-12-06T00:00:00.000Z';

function tenantBucket(slug: string): BucketRule {
  return {
    id: `${TENANT_BUCKET_PREFIX}${slug}`,
    public: true,
    maxBytes: 2 * MIB,
    mimeTypes: TENANT_IMAGE_TYPES,
    pathPrefixes: ['logo/', 'favicon/'],
    tenantSlug: slug,
  };
}

/** True when `slug` can name a bucket `tenant-<slug>` (the bucket exists for a caller that may see the tenant). */
export function isTenantBucketSlug(slug: string): boolean {
  return TENANT_SLUG.test(slug);
}

/** The rule of a known bucket or of `tenant-<slug>` for a slug in `tenantSlugs` (the caller's tenants); else null. */
export function resolveBucket(id: string, tenantSlugs: ReadonlySet<string>): BucketRule | null {
  const fixed = FIXED_BUCKETS.find((b) => b.id === id);
  if (fixed) return fixed;
  if (!id.startsWith(TENANT_BUCKET_PREFIX)) return null;
  const slug = id.slice(TENANT_BUCKET_PREFIX.length);
  return isTenantBucketSlug(slug) && tenantSlugs.has(slug) ? tenantBucket(slug) : null;
}

/** One row of GET /storage/v1/bucket (storage-js `Bucket`). */
export function bucketRow(b: BucketRule): Record<string, unknown> {
  return {
    id: b.id,
    name: b.id,
    owner: '',
    public: b.public,
    file_size_limit: b.maxBytes,
    allowed_mime_types: b.mimeTypes === null ? null : [...b.mimeTypes],
    created_at: BUCKET_REGISTRY_TIMESTAMP,
    updated_at: BUCKET_REGISTRY_TIMESTAMP,
  };
}

/** GET /storage/v1/bucket rows (fixed rows plus one per slug in `tenantSlugs`, the tenants the caller may see). */
export function listBucketRows(tenantSlugs: ReadonlySet<string>): unknown[] {
  const tenants = [...tenantSlugs].filter(isTenantBucketSlug).sort().map(tenantBucket);
  return [...FIXED_BUCKETS, ...tenants].map(bucketRow);
}

/** An RFQ as the FPATH rule sees it. */
export interface FpathRfq {
  id: string;
  rfq_number: string | null;
}

/** No '.' or '..' segment, no empty segment and no backslash anywhere in the path. */
function staysUnderPrefix(path: string): boolean {
  const wrapped = `/${path}/`;
  return !wrapped.includes('/../') && !wrapped.includes('/./') && !path.includes('//') && !path.includes('\\');
}

/** The RFQ's number when it can be a key prefix at all (one whole first segment) and `path` starts with it and '/'. */
function numberPrefixOf(path: string, rfq: FpathRfq): string | null {
  const n = rfq.rfq_number;
  if (typeof n !== 'string' || n === '' || n.includes('/')) return null;
  return path.startsWith(`${n}/`) ? n : null;
}

/**
 * The FPATH rule (§4.6.1), with the clauses of the SQL rule in data/policy/rules.ts: a stored path belongs to an RFQ
 * only when it starts with that RFQ's id or its number, followed by a slash (both upload paths build it so:
 * `<rfq_id>/<part_id>/<name>`, `<rfq_number>/part-…/<name>`), and stays under that prefix (no '.' or '..' segment,
 * no empty segment, no backslash). `numberHolders` lists the RFQs the prefix is compared with: every RFQ that carries
 * `rfq`'s number or has it (in any letter case) as its id, and every RFQ whose number is `rfq`'s id in any letter
 * case; `rfq` itself may be among them. The id counts only while no other RFQ there carries it as its number. A number
 * counts only as the whole first segment (it holds no '/') and only while it belongs to this RFQ alone: no other RFQ
 * there carries the same number or has it as its id. So a number shared by two RFQs, or equal to another RFQ's id,
 * never reaches another RFQ's files, and while a number equals another RFQ's id, neither RFQ reaches keys under it.
 */
export function fpathMatches(path: string, rfq: FpathRfq, numberHolders: readonly FpathRfq[]): boolean {
  if (!staysUnderPrefix(path)) return false;
  const others = numberHolders.filter((h) => h.id !== rfq.id);
  if (rfq.id !== '' && path.startsWith(`${rfq.id}/`)) {
    const id = rfq.id.toLowerCase();
    if (!others.some((h) => h.rfq_number !== null && h.rfq_number.toLowerCase() === id)) return true;
  }
  const n = numberPrefixOf(path, rfq);
  if (n === null) return false;
  const asId = n.toLowerCase();
  return !others.some((h) => h.rfq_number === n || h.id.toLowerCase() === asId);
}

/** The path lies under one of the bucket's upload prefixes (always true without prefixes). */
function underPrefixes(b: BucketRule, path: string | undefined): boolean {
  if (b.pathPrefixes === null) return true;
  if (path === undefined) return false;
  return b.pathPrefixes.some((p) => path.startsWith(p) && path.length > p.length);
}

async function tenantAdminOf(b: BucketRule, ctx: AuthContext, deps: StorageDeps): Promise<boolean> {
  if (b.tenantSlug === null || ctx.tenantAdminIds.length === 0) return false;
  const tenantId = await deps.tenantIdOfSlug(b.tenantSlug);
  return tenantId !== null && ctx.tenantAdminIds.includes(tenantId);
}

/**
 * Whether the principal of `ctx` may perform `action` on bucket `b` (§4.10.1). `path` is the normalised object path
 * inside the bucket (keys.ts `objectPath`): reads of `rfq-files` by a non-staff user and uploads to buckets with
 * path prefixes need it and are refused without it. The fifth parameter is an addition to the §4.10.4 signature
 * (optional, so the wave-0 call shape stays valid; recorded as a build amendment).
 */
export async function storageAllowed(b: BucketRule, action: StorageAction, ctx: AuthContext, deps: StorageDeps, path?: string): Promise<boolean> {
  const kind = ctx.principal.kind;
  if (kind === 'service') return true;
  if (kind === 'anon' && action !== 'read') return false;
  if (b.tenantSlug !== null) {
    switch (action) {
      case 'read':
        return true;
      case 'list':
        return ctx.superAdmin || (await tenantAdminOf(b, ctx, deps));
      case 'upload':
      case 'overwrite':
        return underPrefixes(b, path) && (ctx.superAdmin || (await tenantAdminOf(b, ctx, deps)));
      case 'delete':
        return ctx.superAdmin;
    }
  }
  switch (b.id) {
    case 'sitemaps':
      if (action === 'read') return true;
      return action === 'list' && ctx.staff;
    case 'rfq-files':
      if (ctx.staff) return true;
      if (action !== 'read' || kind !== 'user' || path === undefined) return false;
      return deps.rfqFileVisible(path);
    case 'quote-files':
    case 'documents':
      return ctx.staff;
    default:
      return false;
  }
}

// ===== The lookups on the engine =====

function columnItems(...names: string[]): SelectItem[] {
  return names.map((name) => ({ kind: 'column', name }));
}

function readQuery(select: SelectItem[], where: ReadonlyArray<Condition | Logic>): ReadQuery {
  return { select, where, order: [], limit: null, offset: null, count: false, single: false, head: false };
}

function textOf(row: unknown, column: string): string | null {
  const v = row !== null && typeof row === 'object' ? (row as Record<string, unknown>)[column] : undefined;
  return typeof v === 'string' ? v : null;
}

function rfqsOf(rows: readonly unknown[]): FpathRfq[] {
  const out: FpathRfq[] = [];
  for (const row of rows) {
    const id = textOf(row, 'id');
    if (id !== null) out.push({ id, rfq_number: textOf(row, 'rfq_number') });
  }
  return out;
}

/** The text form of an id (8-4-4-4-12 hex digits), the only numbers that can equal an RFQ's id. */
const ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * slug → id of every tenant whose `tenant-<slug>` bucket exists for the principal of `ctx`: the tenants rows it may
 * select, read under `ctx` itself so the row policy of §4.6.2 decides (active tenants for everyone; every tenant for
 * super_admin and the service principal; its own tenants for a tenant admin). Slugs that are not one DNS label name
 * no bucket and are left out.
 */
export async function tenantBucketsVisibleTo(engine: DataEngine, ctx: AuthContext): Promise<Map<string, string>> {
  const result = await engine.select('tenants', readQuery(columnItems('id', 'slug'), []), ctx);
  const map = new Map<string, string>();
  for (const row of result.rows) {
    const id = textOf(row, 'id');
    const slug = textOf(row, 'slug');
    if (id !== null && slug !== null && isTenantBucketSlug(slug)) map.set(slug, id);
  }
  return map;
}

/**
 * `StorageDeps.rfqFileVisible` on the engine. The rfq_files rows whose file_path is exactly `path` are read under
 * `ctx` itself, so the row policies decide which rows the principal may select; the id and number of the RFQs of
 * those rows only are then read under `service`, and the answer is true only when one of those rows passes FPATH
 * against its own RFQ (all rows share `path`, so that is: one of their RFQs matches `fpathMatches`). The RFQs the
 * prefix is compared with are read under `service` too (id and number only): for a path under one of those RFQs' ids,
 * the RFQs whose number is that id in any letter case; for a path under one of their numbers, the RFQs that carry that
 * number or have it as their id. So an id or a number counts only while it belongs to that RFQ alone. For a production
 * partner the path must also be a file partnerPartFiles gives, unless the partner sent the RFQ itself as a customer.
 */
export async function rfqFileVisibleVia(engine: DataEngine, ctx: AuthContext, service: AuthContext, path: string): Promise<boolean> {
  const where: Condition[] = [{ kind: 'cond', column: 'file_path', op: 'eq', negate: false, value: path }];
  const files = await engine.select('rfq_files', readQuery(columnItems('rfq_id', 'file_path'), where), ctx);
  const rfqIds = [
    ...new Set(
      files.rows
        .filter((r) => textOf(r, 'file_path') === path)
        .map((r) => textOf(r, 'rfq_id'))
        .filter((id): id is string => id !== null),
    ),
  ];
  if (rfqIds.length === 0) return false;
  const byId: Condition[] = [{ kind: 'cond', column: 'id', op: 'in', negate: false, value: rfqIds }];
  const own = rfqsOf((await engine.select('rfqs', readQuery(columnItems('id', 'rfq_number'), byId), service)).rows).filter((q) => rfqIds.includes(q.id));
  // RFQ ids are uuids (hex digits and '-'), so an ilike pattern of an id is that literal text in any letter case.
  const idPrefixes = [...new Set(own.filter((q) => q.id !== '' && path.startsWith(`${q.id}/`)).map((q) => q.id.toLowerCase()))];
  const numbers = [...new Set(own.map((q) => numberPrefixOf(path, q)).filter((n): n is string => n !== null))];
  const terms: Condition[] = idPrefixes.map((id) => ({ kind: 'cond', column: 'rfq_number', op: 'ilike', negate: false, value: id }));
  if (numbers.length > 0) {
    terms.push({ kind: 'cond', column: 'rfq_number', op: 'in', negate: false, value: numbers });
    const ids = [...new Set(numbers.filter((n) => ID_SHAPE.test(n)).map((n) => n.toLowerCase()))];
    if (ids.length > 0) terms.push({ kind: 'cond', column: 'id', op: 'in', negate: false, value: ids });
  }
  if (terms.length === 0) return false;
  const holding: Array<Condition | Logic> = terms.length === 1 ? terms : [{ kind: 'or', items: terms }];
  const holders = rfqsOf((await engine.select('rfqs', readQuery(columnItems('id', 'rfq_number'), holding), service)).rows);
  const matching = own.filter((q) => fpathMatches(path, q, holders)).map((q) => q.id);
  return ctx.partner && matching.length > 0 ? partnerMayRead(engine, ctx, service, path, matching) : matching.length > 0;
}

/** Whether `path` is a file a partner gets of one of these RFQs, or the partner sent one of them itself as a customer. */
async function partnerMayRead(engine: DataEngine, ctx: AuthContext, service: AuthContext, path: string, rfqIds: readonly string[]): Promise<boolean> {
  const of = (column: string): Condition[] => [{ kind: 'cond', column, op: 'in', negate: false, value: [...rfqIds] }];
  const rfqs = (await engine.select('rfqs', readQuery(columnItems('id', 'customer_id', 'parts_details'), of('id')), service)).rows;
  if (rfqs.some((q) => ctx.customerIds.includes(textOf(q, 'customer_id') ?? ''))) return true;
  const files = (await engine.select('rfq_files', readQuery(columnItems('id', 'rfq_id', 'part_id', 'file_name', 'file_path', 'file_type', 'source'), of('rfq_id')), service)).rows;
  return rfqs.some((q) => {
    const stored = files.filter((f) => textOf(f, 'rfq_id') === textOf(q, 'id')) as unknown as StoredPartFile[];
    return partnerPartFiles(stored, (q as Record<string, unknown>).parts_details).some((f) => f.file.file_path === path);
  });
}

/** The engine-backed lookups of one storage request, plus the caller's tenant map they share. */
export interface EngineStorageDeps extends StorageDeps {
  /** `tenantBucketsVisibleTo(engine, ctx)`, read at most once per request and only when first needed. */
  tenants(): Promise<ReadonlyMap<string, string>>;
}

/**
 * The `StorageDeps` of a request on the engine: `ctx` is the caller's context (it decides which rfq_files and tenants
 * rows count), `service` the service principal's context (used only to read the id and number of the RFQs of rows
 * the caller may already select).
 */
export function engineStorageDeps(engine: DataEngine, ctx: AuthContext, service: AuthContext): EngineStorageDeps {
  let tenants: Promise<Map<string, string>> | null = null;
  const loadTenants = (): Promise<Map<string, string>> => (tenants ??= tenantBucketsVisibleTo(engine, ctx));
  return {
    rfqFileVisible: (path) => rfqFileVisibleVia(engine, ctx, service, path),
    tenantIdOfSlug: async (slug) => (await loadTenants()).get(slug) ?? null,
    tenants: loadTenants,
  };
}
