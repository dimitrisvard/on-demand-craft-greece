// Object download, signing and delete (PHASE7_SPEC.md §4.10.3), and the per-request call state the other storage
// modules share.
//
// Reads answer a missing object and an object the caller may not read with the same 400 "Object not found", so a
// caller cannot learn which keys exist. Authenticated and signed downloads are marked `private, no-store`; public
// downloads keep the object's own Cache-Control. A delete the caller may not perform deletes nothing and answers `[]`.

import type { AuthContext, DataPrincipal } from '../../../../shared/src/data/types';
import type { BucketRule, StorageAction } from '../../../../shared/src/storage/compat/buckets';
import { attachmentDisposition, objectHeaders } from '../../../../shared/src/storage/compat/headers';
import {
  keyBaseName,
  literalObjectKey,
  objectKey,
  objectNotFound,
  objectPath,
  StorageError,
  storageUnavailable,
} from '../../../../shared/src/storage/compat/keys';
import { bucketIdFromSegment, servePublicObject } from '../../../../shared/src/storage/compat/public-read';
import { signObjectToken, verifyObjectToken } from '../../../../shared/src/storage/compat/signed-url';
import { SIGNED_URL_MAX_SEC, SIGNED_URL_MIN_SEC, STORAGE_LIST_MAX } from '../../../../shared/src/data/constants';
import type { DataPlaneEnv } from '../env';

/** Everything a storage handler needs for one request; built by router.ts. */
export interface StorageCall {
  request: Request;
  url: URL;
  method: string;
  env: DataPlaneEnv;
  principal: DataPrincipal;
  /** The principal's auth context (built for a user; empty sets for anon; service bypasses every rule). */
  ctx: AuthContext;
  /** `customMetadata.owner` of uploaded objects: the user id, or `service`. */
  owner: string;
  nowSec: number;
  uuid(): string;
  /** R2 microns-storage; throws 503 when the binding is missing. */
  store(): R2Bucket;
  /** Slugs of the tenants whose bucket exists for this caller (the tenants rows it may select; one read per request, only when needed). */
  tenantSlugs(): Promise<ReadonlySet<string>>;
  /** The registry rule of a bucket id taken from a URL segment; throws 404 "Bucket not found". */
  bucket(segment: string): Promise<BucketRule>;
  /** storageAllowed() with this request's context and lookups. */
  allowed(b: BucketRule, action: StorageAction, path?: string): Promise<boolean>;
}

/** Bytes a JSON request body of the storage surface may have. */
const MAX_JSON_BODY_BYTES = 256 * 1024;

/** Heads run in parallel when a delete collects the objects it removes. */
const HEAD_CONCURRENCY = 16;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

export function invalidRequest(message: string): StorageError {
  return new StorageError(400, '400', 'InvalidRequest', message);
}

/** The Content-Length of a request as a non-negative integer, or null when absent or malformed. */
export function declaredLength(request: Request): number | null {
  const value = request.headers.get('content-length');
  return value !== null && /^\d{1,15}$/.test(value.trim()) ? Number(value.trim()) : null;
}

/** An ES2024 resizable ArrayBuffer (the ES2023 lib of this package does not declare one). */
export interface GrowableBuffer extends ArrayBuffer {
  readonly maxByteLength: number;
  resize(byteLength: number): void;
}
const GrowableBuffer = ArrayBuffer as unknown as new (byteLength: number, options: { maxByteLength: number }) => GrowableBuffer;

/** Makes the empty buffer a body is read into, growable up to `maxByteLength` bytes. */
export type BodyBufferAllocator = (maxByteLength: number) => GrowableBuffer;

/** An empty resizable ArrayBuffer that can grow to `maxByteLength` bytes. */
export const growableBuffer: BodyBufferAllocator = (maxByteLength) => new GrowableBuffer(0, { maxByteLength });

/**
 * The body bytes, read until `cap`; one byte more throws `tooBig` (the rest is not read).
 *
 * A body is held once: each chunk is copied into the result as it arrives and no chunk is kept. The result is one
 * resizable ArrayBuffer (from `allocate`) whose length is the bytes read so far: a declared length is only its upper
 * bound and is never allocated before the bytes arrive. With a declared Content-Length, one over `cap` throws
 * `tooBig` before any byte is read; otherwise the buffer grows to at most that length, more bytes than declared throw
 * `tooBig`, and fewer give the bytes that arrived. Without one the buffer grows to at most `cap`.
 */
export async function readCappedBytes(
  request: Request,
  cap: number,
  tooBig: () => StorageError,
  allocate: BodyBufferAllocator = growableBuffer,
): Promise<Uint8Array> {
  const declared = declaredLength(request);
  if (declared !== null && declared > cap) throw tooBig();
  if (request.body === null) return new Uint8Array(0);
  const limit = declared ?? cap;
  const buffer = allocate(limit);
  // A view without a length tracks the buffer as it grows.
  const out = new Uint8Array(buffer);
  const reader = request.body.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.byteLength > limit - at) {
      await reader.cancel().catch(() => {});
      throw tooBig();
    }
    buffer.resize(at + value.byteLength);
    out.set(value, at);
    at += value.byteLength;
  }
  return new Uint8Array(buffer, 0, at);
}

/** The JSON object of a request body; an empty body is `{}`; anything else that is not an object → 400. */
export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const bytes = await readCappedBytes(request, MAX_JSON_BODY_BYTES, () => invalidRequest('Request body is too large'));
  const text = new TextDecoder().decode(bytes);
  if (text.trim() === '') return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalidRequest('Request body is not valid JSON');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalidRequest('Request body must be a JSON object');
  return value as Record<string, unknown>;
}

/** The id of an object: the uuid stored at upload, else one derived from the R2 version (copied objects). */
export function objectId(obj: R2Object): string {
  const stored = obj.customMetadata?.id;
  if (typeof stored === 'string' && UUID.test(stored)) return stored.toLowerCase();
  const hex = obj.version.toLowerCase().replace(/[^0-9a-f]/g, '').padEnd(32, '0').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** The `metadata` object storage-js reports for an object. */
export function objectMetadata(obj: R2Object): Record<string, unknown> {
  const uploaded = obj.uploaded.toISOString();
  return {
    eTag: obj.httpEtag,
    size: obj.size,
    mimetype: obj.httpMetadata?.contentType || 'application/octet-stream',
    cacheControl: obj.httpMetadata?.cacheControl || 'max-age=3600',
    lastModified: uploaded,
    contentLength: obj.size,
    httpStatusCode: 200,
  };
}

/** Headers added to a successful download: private caching for non-public routes, `?download` as an attachment. */
function finishDownload(response: Response, url: URL, key: string, privateCache: boolean): Response {
  if (response.status !== 200) return response;
  if (privateCache) response.headers.set('cache-control', 'private, no-store');
  const download = url.searchParams.get('download');
  if (download !== null) response.headers.set('content-disposition', attachmentDisposition(download !== '' ? download : keyBaseName(key)));
  return response;
}

async function serveKey(call: StorageCall, key: string): Promise<Response> {
  const store = call.store();
  if (call.method === 'HEAD') {
    const head = await store.head(key);
    if (head === null) throw objectNotFound();
    return new Response(null, { status: 200, headers: objectHeaders(head, key) });
  }
  const obj = await store.get(key);
  if (obj === null) throw objectNotFound();
  return new Response(obj.body, { status: 200, headers: objectHeaders(obj, key) });
}

/** GET/HEAD /object/<bucket>/<path> and /object/authenticated/<bucket>/<path>: the bucket's read rule. */
export async function readObject(call: StorageCall, bucketSegment: string, rawPath: string): Promise<Response> {
  const rule = await call.bucket(bucketSegment);
  const path = objectPath(rawPath);
  const key = objectKey(rule.id, rawPath);
  if (!(await call.allowed(rule, 'read', path))) throw objectNotFound();
  return finishDownload(await serveKey(call, key), call.url, key, true);
}

/** GET/HEAD /object/public/<bucket>/<path>: public buckets only, no auth. */
export async function readPublicObject(call: StorageCall, bucketSegment: string, rawPath: string): Promise<Response> {
  const id = bucketIdFromSegment(bucketSegment) ?? '';
  const slugs: ReadonlySet<string> = id.startsWith('tenant-') ? await call.tenantSlugs() : new Set();
  const response = await servePublicObject(call.store(), id, rawPath, call.method === 'HEAD' ? 'HEAD' : 'GET', slugs);
  if (response.status === 503) throw storageUnavailable();
  if (response.status !== 200) return response;
  return finishDownload(response, call.url, objectKey(id, rawPath), false);
}

function signingSecret(call: StorageCall): string {
  const secret = call.env.AUTH_JWT_SECRET;
  if (typeof secret !== 'string' || secret === '') throw storageUnavailable();
  return secret;
}

function expiresInOf(value: unknown): number {
  const n = typeof value === 'string' && /^\d{1,7}$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw invalidRequest('expiresIn is required');
  const seconds = Math.floor(n);
  if (seconds < SIGNED_URL_MIN_SEC || seconds > SIGNED_URL_MAX_SEC) {
    throw invalidRequest(`expiresIn must be between ${SIGNED_URL_MIN_SEC} and ${SIGNED_URL_MAX_SEC}`);
  }
  return seconds;
}

/** POST /object/sign/<bucket>/<path> `{expiresIn}` → `{"signedURL":"/object/sign/<bucket>/<path>?token=<t>"}`. */
export async function signObject(call: StorageCall, bucketSegment: string, rawPath: string): Promise<Response> {
  const rule = await call.bucket(bucketSegment);
  const path = objectPath(rawPath);
  const key = objectKey(rule.id, rawPath);
  const expiresIn = expiresInOf((await readJsonBody(call.request)).expiresIn);
  if (!(await call.allowed(rule, 'read', path))) throw objectNotFound();
  const secret = signingSecret(call);
  if ((await call.store().head(key)) === null) throw objectNotFound();
  const token = await signObjectToken(secret, key, expiresIn, call.nowSec);
  // Relative to /storage/v1 and not encoded: storage-js prefixes the storage URL and encodes the whole (wire §4.2).
  return jsonResponse(200, { signedURL: `/object/sign/${key}?token=${token}` });
}

/** GET/HEAD /object/sign/<bucket>/<path>?token=…: the token alone authorises the read of exactly that key. */
export async function readSignedObject(call: StorageCall, bucketSegment: string, rawPath: string): Promise<Response> {
  const id = bucketIdFromSegment(bucketSegment);
  if (id === null) throw new StorageError(400, '400', 'InvalidJWT', 'invalid signature');
  const key = objectKey(id, rawPath);
  const token = call.url.searchParams.get('token');
  const secret = signingSecret(call);
  const verdict = token ? await verifyObjectToken(secret, token, key, call.nowSec) : 'invalid';
  if (verdict === 'expired') throw new StorageError(400, '400', 'InvalidJWT', 'jwt expired');
  if (verdict !== 'ok') throw new StorageError(400, '400', 'InvalidJWT', 'invalid signature');
  return finishDownload(await serveKey(call, key), call.url, key, true);
}

/** DELETE /object/<bucket> `{prefixes: [names]}` → the deleted objects. */
export async function removeObjects(call: StorageCall, bucketSegment: string): Promise<Response> {
  const rule = await call.bucket(bucketSegment);
  const names = (await readJsonBody(call.request)).prefixes;
  if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) throw invalidRequest('prefixes must be an array of strings');
  if (names.length > STORAGE_LIST_MAX) throw invalidRequest(`At most ${STORAGE_LIST_MAX} objects per request`);
  if (!(await call.allowed(rule, 'delete'))) return jsonResponse(200, []);
  const keys = new Set<string>();
  for (const name of names as string[]) {
    try {
      keys.add(literalObjectKey(rule.id, name));
    } catch {
      // A name that is not a valid key names no object.
    }
  }
  const store = call.store();
  const list = [...keys];
  const found: R2Object[] = [];
  for (let i = 0; i < list.length; i += HEAD_CONCURRENCY) {
    const heads = await Promise.all(list.slice(i, i + HEAD_CONCURRENCY).map((k) => store.head(k)));
    for (const h of heads) if (h !== null) found.push(h);
  }
  if (found.length > 0) await store.delete(found.map((o) => o.key));
  const prefix = `${rule.id}/`;
  return jsonResponse(
    200,
    found.map((o) => {
      const uploaded = o.uploaded.toISOString();
      return {
        bucket_id: rule.id,
        name: o.key.slice(prefix.length),
        id: objectId(o),
        updated_at: uploaded,
        created_at: uploaded,
        last_accessed_at: uploaded,
        metadata: objectMetadata(o),
      };
    }),
  );
}
