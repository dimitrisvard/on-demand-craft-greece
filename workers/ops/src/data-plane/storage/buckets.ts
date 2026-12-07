// Bucket endpoints answered from the registry (PHASE7_SPEC.md §4.10.3).
//
// The registry is fixed (shared storage/compat/buckets.ts), so these calls never change state: listing and reading
// answer the registry rows to any principal, with a tenant bucket only for a tenant the caller may see (an inactive
// tenant's bucket is unknown to everyone but super_admin, that tenant's admin and the service principal); creating or
// updating a known bucket succeeds without effect (the app calls both before uploads); an unknown name is refused;
// deleting or emptying a bucket is never allowed.

import { bucketRow, listBucketRows, resolveBucket } from '../../../../shared/src/storage/compat/buckets';
import { notSupported, StorageError } from '../../../../shared/src/storage/compat/keys';
import { jsonResponse, readJsonBody, type StorageCall } from './objects';

function notAllowed(): StorageError {
  return new StorageError(403, '403', 'Unauthorized', 'Not allowed');
}

/** `segments` is the path after `bucket/` split on `/` (empty for /storage/v1/bucket itself). */
export async function handleBuckets(call: StorageCall, segments: readonly string[]): Promise<Response> {
  const method = call.method;
  const parts = segments.filter((s, i) => !(s === '' && i === segments.length - 1));
  if (parts.length === 0) {
    if (method === 'GET') return jsonResponse(200, listBucketRows(await call.tenantSlugs()));
    if (method === 'POST') {
      const body = await readJsonBody(call.request);
      const id = typeof body.id === 'string' ? body.id : typeof body.name === 'string' ? body.name : null;
      const known = id === null ? null : resolveBucket(id, id.startsWith('tenant-') ? await call.tenantSlugs() : new Set<string>());
      if (known === null) throw new StorageError(400, '400', 'InvalidBucket', 'Bucket is not configured');
      return jsonResponse(200, { name: known.id });
    }
    throw notSupported();
  }
  if (parts.length === 2 && parts[1] === 'empty') {
    if (method === 'POST') throw notAllowed();
    throw notSupported();
  }
  if (parts.length !== 1) throw notSupported();
  if (method === 'DELETE') throw notAllowed();
  if (method !== 'GET' && method !== 'PUT') throw notSupported();
  const rule = await call.bucket(parts[0]);
  if (method === 'GET') return jsonResponse(200, bucketRow(rule));
  return jsonResponse(200, { message: 'Successfully updated' });
}
