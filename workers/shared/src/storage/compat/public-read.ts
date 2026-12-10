// Public object reads (GET/HEAD /storage/v1/object/public/…), also served in-process by the site
// (PHASE7_SPEC.md §4.10.3, §4.13).
//
// Only a public bucket of the registry answers with bytes (and the object's own Cache-Control); a known bucket that
// is not public answers as if the object were missing, and a name outside the registry answers "Bucket not found".
// Failures of the store answer 503 in the storage error shape, never 500. `bucket` is the decoded bucket id
// (`bucketIdFromSegment`), `rawPath` the still percent-encoded rest of the URL path. `tenantSlugs` are the tenants
// whose bucket exists for the caller (buckets.ts `tenantBucketsVisibleTo`): for an anonymous read, the active tenants
// only, so an inactive tenant's bucket answers "Bucket not found"; it is consulted only for `tenant-` names.

import { resolveBucket } from './buckets';
import { objectHeaders } from './headers';
import { bucketNotFound, objectKey, objectNotFound, StorageError, storageErrorResponse, storageUnavailable } from './keys';

/** A bucket id taken from a URL segment (decoded once); null when it does not decode. */
export function bucketIdFromSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export async function servePublicObject(
  store: R2Bucket,
  bucket: string,
  rawPath: string,
  method: 'GET' | 'HEAD',
  tenantSlugs: ReadonlySet<string>,
): Promise<Response> {
  try {
    const rule = resolveBucket(bucket, tenantSlugs);
    if (rule === null) throw bucketNotFound();
    if (!rule.public) throw objectNotFound();
    const key = objectKey(rule.id, rawPath);
    if (method === 'HEAD') {
      const head = await store.head(key);
      if (head === null) throw objectNotFound();
      return new Response(null, { status: 200, headers: objectHeaders(head, key) });
    }
    const obj = await store.get(key);
    if (obj === null) throw objectNotFound();
    return new Response(obj.body, { status: 200, headers: objectHeaders(obj, key) });
  } catch (e) {
    // The caller's request log line records the 503 (G7-8); the error itself may carry the key, so it is not logged.
    return storageErrorResponse(e instanceof StorageError ? e : storageUnavailable(), method);
  }
}
