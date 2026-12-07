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
// Lookups go through the engine (shared buckets.ts `engineStorageDeps`), both under the caller's own context so the
// row policies of §4.6.2 decide: the tenants it may select (slug → id, one read per request when a tenant bucket or
// the bucket list is involved), so an inactive tenant's bucket exists only for super_admin, that tenant's admin and
// the service principal; and the rfq_files rows a non-staff reader may select, plus the FPATH rule. Unexpected
// failures answer 503 in the storage error shape, never 500, and log one line with the error name only.

import type { DataEngine } from '../../../../shared/src/data/engine';
import type { AuthContext, DataPrincipal } from '../../../../shared/src/data/types';
import { formatLogLine } from '../../../../shared/src/http/log';
import { engineStorageDeps, resolveBucket, storageAllowed } from '../../../../shared/src/storage/compat/buckets';
import { bucketNotFound, notSupported, StorageError, storageErrorResponse, storageUnavailable } from '../../../../shared/src/storage/compat/keys';
import { bucketIdFromSegment } from '../../../../shared/src/storage/compat/public-read';
import { LOG_PREFIX } from '../../env';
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
  const deps = engineStorageDeps(o.engine, ctx, bareContext({ kind: 'service' }, now));
  const tenantSlugs = async (): Promise<ReadonlySet<string>> => new Set((await deps.tenants()).keys());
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
    // The request log line of the data-plane app records the 503; the error may carry a key or a path, so only its
    // name is logged, in the event format of the other surfaces (not the `data <surface> …` request-line format).
    console.error(formatLogLine(LOG_PREFIX, 'storage surface failed', { error: e instanceof Error ? e.name : 'unknown' }));
    return storageErrorResponse(storageUnavailable(), request.method.toUpperCase());
  }
}
