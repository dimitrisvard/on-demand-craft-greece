// The /storage/v1 surface: Storage subset on R2 microns-storage (PHASE7_SPEC.md §4.10, D7-10).
//
// Routes (`path` is the raw, still percent-encoded part of the URL path after /storage/v1/):
//   bucket, bucket/<id>, bucket/<id>/empty                  registry answers (buckets.ts)
//   object/public/<bucket>/<path>             GET HEAD      public buckets, no auth
//   object/authenticated/<bucket>/<path>      GET HEAD      the bucket's read rule
//   object/sign/<bucket>/<path>               POST          signed URL for a readable object
//                                             GET HEAD      the object, authorised by the token alone
//   object/list/<bucket>                      POST          folder listing (list.ts)
//   object/<bucket>/<path>                    GET HEAD      the bucket's read rule
//                                             POST          upload (upload.ts)
//   object/<bucket>                           DELETE        delete `{prefixes}`
//   update, move, copy, info, upload/sign, render/*, bulk sign: 400 NotSupported; any other path: 404.
//
// Lookups go through the engine: the tenants (slug → id, one read per request when a tenant bucket is involved) as
// the service principal, and the rfq_files rows a non-staff reader may select under its own principal, so the
// row policies of §4.6 decide visibility. Unexpected failures answer 503 in the storage error shape, never 500.

import type { DataEngine } from '../../../../shared/src/data/engine';
import type { AuthContext, Condition, DataPrincipal, ReadQuery, SelectItem } from '../../../../shared/src/data/types';
import { fpathMatches, isTenantBucketSlug, resolveBucket, storageAllowed, type StorageDeps } from '../../../../shared/src/storage/compat/buckets';
import { bucketNotFound, notSupported, StorageError, storageErrorResponse, storageUnavailable } from '../../../../shared/src/storage/compat/keys';
import { bucketIdFromSegment } from '../../../../shared/src/storage/compat/public-read';
import type { DataPlaneEnv } from '../env';
import { handleBuckets } from './buckets';
import { handleList } from './list';
import { readObject, readPublicObject, readSignedObject, removeObjects, signObject, type StorageCall } from './objects';
import { handleUpload } from './upload';

export interface StorageRouterOptions { env: DataPlaneEnv; principal: DataPrincipal; auth: AuthContext | null; engine: DataEngine }

function routeNotFound(): StorageError {
  return new StorageError(404, '404', 'not_found', 'Route not found');
}

/** Canonical timestamp of `d` (F7-9): `YYYY-MM-DDTHH:MM:SS[.f]+00:00`, fraction trimmed. */
function canonicalNow(d: Date): string {
  return d.toISOString().replace(/Z$/, '').replace(/\.?0+$/, '') + '+00:00';
}

/** The context of a principal that needs no lookup: service (bypasses every rule) or anon (empty sets). */
function bareContext(principal: DataPrincipal, now: string): AuthContext {
  return {
    principal,
    uid: null,
    email: null,
    roles: [],
    staff: false,
    admin: false,
    superAdmin: false,
    partner: false,
    customerIds: [],
    partnerIds: [],
    tenantIds: [],
    tenantAdminIds: [],
    now,
  };
}

function columns(...names: string[]): SelectItem[] {
  return names.map((name) => ({ kind: 'column', name }));
}

function read(select: SelectItem[], where: Condition[]): ReadQuery {
  return { select, where, order: [], limit: null, offset: null, count: false, single: false, head: false };
}

function eq(column: string, value: string): Condition {
  return { kind: 'cond', column, op: 'eq', negate: false, value };
}

function anyOf(column: string, values: readonly string[]): Condition {
  return { kind: 'cond', column, op: 'in', negate: false, value: values };
}

function str(row: unknown, column: string): string | null {
  const v = row !== null && typeof row === 'object' ? (row as Record<string, unknown>)[column] : undefined;
  return typeof v === 'string' ? v : null;
}

/** slug → id of every tenant whose slug can name a bucket. */
async function readTenants(engine: DataEngine, service: AuthContext): Promise<Map<string, string>> {
  const result = await engine.select('tenants', read(columns('id', 'slug'), []), service);
  const map = new Map<string, string>();
  for (const row of result.rows) {
    const id = str(row, 'id');
    const slug = str(row, 'slug');
    if (id !== null && slug !== null && isTenantBucketSlug(slug)) map.set(slug, id);
  }
  return map;
}

/**
 * True when the principal of `ctx` may select an rfq_files row whose file_path is exactly `path` and `path` starts
 * with that row's RFQ id or number (FPATH). The row read runs under the caller's own context; the RFQ lookup only
 * fetches id and number of the RFQs those visible rows belong to.
 */
async function rfqFileVisible(engine: DataEngine, ctx: AuthContext, service: AuthContext, path: string): Promise<boolean> {
  const files = await engine.select('rfq_files', read(columns('rfq_id', 'file_path'), [eq('file_path', path)]), ctx);
  const rfqIds = [...new Set(files.rows.filter((r) => str(r, 'file_path') === path).map((r) => str(r, 'rfq_id')).filter((id): id is string => id !== null))];
  if (rfqIds.length === 0) return false;
  const rfqs = await engine.select('rfqs', read(columns('id', 'rfq_number'), [anyOf('id', rfqIds)]), service);
  return rfqs.rows.some((q) => {
    const id = str(q, 'id');
    return id !== null && rfqIds.includes(id) && fpathMatches(path, { id, rfq_number: str(q, 'rfq_number') });
  });
}

async function contextFor(o: StorageRouterOptions, now: string): Promise<AuthContext> {
  if (o.principal.kind === 'service') return bareContext(o.principal, now);
  if (o.auth !== null) return o.auth;
  if (o.principal.kind === 'user') return o.engine.context(o.principal);
  return bareContext(o.principal, now);
}

async function storageCall(request: Request, o: StorageRouterOptions): Promise<StorageCall> {
  const nowDate = new Date();
  const now = canonicalNow(nowDate);
  const ctx = await contextFor(o, now);
  const service = bareContext({ kind: 'service' }, now);
  let tenants: Promise<Map<string, string>> | null = null;
  const loadTenants = (): Promise<Map<string, string>> => (tenants ??= readTenants(o.engine, service));
  const deps: StorageDeps = {
    rfqFileVisible: (path) => rfqFileVisible(o.engine, ctx, service, path),
    tenantIdOfSlug: async (slug) => (await loadTenants()).get(slug) ?? null,
  };
  const tenantSlugs = async (): Promise<ReadonlySet<string>> => new Set((await loadTenants()).keys());
  return {
    request,
    url: new URL(request.url),
    method: request.method.toUpperCase(),
    env: o.env,
    principal: o.principal,
    ctx,
    owner: o.principal.kind === 'user' ? o.principal.uid : 'service',
    nowSec: Math.floor(nowDate.getTime() / 1000),
    uuid: () => crypto.randomUUID(),
    store: () => {
      if (!o.env.STORAGE_FILES) throw storageUnavailable();
      return o.env.STORAGE_FILES;
    },
    tenantSlugs,
    bucket: async (segment) => {
      const id = bucketIdFromSegment(segment);
      if (id === null) throw bucketNotFound();
      const rule = resolveBucket(id, id.startsWith('tenant-') ? await tenantSlugs() : new Set<string>());
      if (rule === null) throw bucketNotFound();
      return rule;
    },
    allowed: (b, action, path) => storageAllowed(b, action, ctx, deps, path),
  };
}

function isRead(method: string): boolean {
  return method === 'GET' || method === 'HEAD';
}

async function routeObject(call: StorageCall, segments: readonly string[]): Promise<Response> {
  const method = call.method;
  const [first = '', ...rest] = segments;
  const bucket = rest[0] ?? '';
  const restPath = rest.slice(1).join('/');
  switch (first) {
    case 'public':
      if (!isRead(method)) throw notSupported();
      return readPublicObject(call, bucket, restPath);
    case 'authenticated':
      if (!isRead(method)) throw notSupported();
      return readObject(call, bucket, restPath);
    case 'sign':
      // POST /object/sign/<bucket> (several paths at once) is not offered.
      if (bucket === '' || restPath === '') throw notSupported();
      if (method === 'POST') return signObject(call, bucket, restPath);
      if (isRead(method)) return readSignedObject(call, bucket, restPath);
      throw notSupported();
    case 'list':
      if (method !== 'POST' || bucket === '' || rest.length > 1) throw notSupported();
      return handleList(call, bucket);
    case 'info':
    case 'move':
    case 'copy':
    case 'upload':
      throw notSupported();
    case '':
      throw routeNotFound();
    default: {
      const path = rest.join('/');
      if (path === '') {
        if (method === 'DELETE') return removeObjects(call, first);
        throw notSupported();
      }
      if (isRead(method)) return readObject(call, first, path);
      if (method === 'POST') return handleUpload(call, first, path);
      throw notSupported();
    }
  }
}

/** `path` is the part after /storage/v1/ (e.g. 'bucket', 'object/public/sitemaps/sitemap.xml'), still percent-encoded. */
export async function handleStorage(request: Request, path: string, o: StorageRouterOptions): Promise<Response> {
  try {
    const segments = path.replace(/^\/+/, '').split('/');
    const [head, ...rest] = segments;
    if (head !== 'bucket' && head !== 'object') throw head === 'render' ? notSupported() : routeNotFound();
    const call = await storageCall(request, o);
    return head === 'bucket' ? await handleBuckets(call, rest) : await routeObject(call, rest);
  } catch (e) {
    if (e instanceof StorageError) return storageErrorResponse(e, request.method.toUpperCase());
    // The request log line of the data-plane app records the 503; the error may carry a key, so only its name is logged.
    console.error('[microns-ops] data storage failure', e instanceof Error ? e.name : 'unknown');
    return storageErrorResponse(storageUnavailable(), request.method.toUpperCase());
  }
}
