// Bucket registry and the per-bucket access rules of the storage surface (PHASE7_SPEC.md §4.10.1, D7-10).
//
// The registry is fixed: four named buckets plus one `tenant-<slug>` bucket per existing tenant. Bucket-admin calls
// never change it. The rules are default deny: the service principal may do everything; every other principal only
// what its row below allows; the anonymous principal never writes.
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
// §4.6.1, checked again here).

import type { AuthContext } from '../../data/types';

export interface BucketRule {
  id: string;
  public: boolean;
  maxBytes: number;
  mimeTypes: readonly string[] | null;
  pathPrefixes: readonly string[] | null;
  tenantSlug: string | null;
}

export type StorageAction = 'read' | 'list' | 'upload' | 'overwrite' | 'delete';

export interface StorageDeps { rfqFileVisible(path: string): Promise<boolean>; tenantIdOfSlug(slug: string): Promise<string | null> }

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

/** True when `slug` names a bucket `tenant-<slug>` once a tenant with that slug exists. */
export function isTenantBucketSlug(slug: string): boolean {
  return TENANT_SLUG.test(slug);
}

/** The rule of a known bucket or of `tenant-<slug>` for an existing tenant; else null. */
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

/** GET /storage/v1/bucket rows (fixed rows plus one per existing tenant). */
export function listBucketRows(tenantSlugs: ReadonlySet<string>): unknown[] {
  const tenants = [...tenantSlugs].filter(isTenantBucketSlug).sort().map(tenantBucket);
  return [...FIXED_BUCKETS, ...tenants].map(bucketRow);
}

/**
 * The FPATH rule (§4.6.1): a stored path belongs to an RFQ only when it starts with that RFQ's id or its number,
 * followed by a slash (both upload paths build it so: `<rfq_id>/<part_id>/<name>`, `<rfq_number>/part-…/<name>`).
 */
export function fpathMatches(path: string, rfq: { id: string; rfq_number: string | null }): boolean {
  if (rfq.id !== '' && path.startsWith(`${rfq.id}/`)) return true;
  return typeof rfq.rfq_number === 'string' && rfq.rfq_number !== '' && path.startsWith(`${rfq.rfq_number}/`);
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
