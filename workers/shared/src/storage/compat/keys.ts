// Object keys `<bucket>/<path>` of the microns-storage bucket and the storage error type (PHASE7_SPEC.md §4.10.2,
// §4.10.4).
//
// A path from a URL is percent-decoded once per segment, then split again, so an encoded slash cannot smuggle a
// segment past the checks: leading, trailing and repeated slashes are dropped, and an empty path, a `.` or `..`
// segment, a backslash, a control character or a key over 1,024 bytes is refused with 400 InvalidKey.

import { STORAGE_MAX_KEY_BYTES } from '../../data/constants';

/**
 * A storage-style failure: HTTP status plus the `{statusCode, error, message}` body (§4.10.3). Explicit fields
 * instead of the parameter properties of §4.10.4 (erasable syntax, as every class of §4), same constructor order
 * (BA7-6).
 */
export class StorageError extends Error {
  readonly status: number;
  readonly statusCode: string;
  readonly error: string;
  constructor(status: number, statusCode: string, error: string, message: string) {
    super(message);
    this.status = status;
    this.statusCode = statusCode;
    this.error = error;
  }
}

/** The JSON answer of a StorageError: `{"statusCode":"<n>","error":"<name>","message":"<text>"}`. */
export function storageErrorResponse(e: StorageError, method = 'GET'): Response {
  const body = method === 'HEAD' ? null : JSON.stringify({ statusCode: e.statusCode, error: e.error, message: e.message });
  return new Response(body, { status: e.status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

/** 400 InvalidKey (§4.10.2). */
export function invalidKey(): StorageError {
  return new StorageError(400, '400', 'InvalidKey', 'Invalid key');
}

/** A missing object, and an object the caller may not read: the same answer, so neither is told apart (§4.10.3). */
export function objectNotFound(): StorageError {
  return new StorageError(400, '404', 'not_found', 'Object not found');
}

/** Any name outside the registry (§4.10.1). */
export function bucketNotFound(): StorageError {
  return new StorageError(404, '404', 'Bucket not found', 'Bucket not found');
}

/** Operations of storage-js the data plane does not offer (§4.10.3). */
export function notSupported(): StorageError {
  return new StorageError(400, '400', 'NotSupported', 'Operation not supported');
}

/** The storage surface's answer to its own unexpected failures (§4.14): 503, never 500. */
export function storageUnavailable(): StorageError {
  return new StorageError(503, '503', 'Unavailable', 'Temporarily unavailable');
}

// C0 and C1 control characters and DEL.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function utf8Length(s: string): number {
  return new TextEncoder().encode(s).byteLength;
}

/**
 * The checked segments of a path. `decode`: the path comes from a URL and each segment is percent-decoded once
 * (paths inside JSON bodies are literal). `allowEmpty` admits the bucket root (list prefixes).
 */
function pathSegments(path: string, decode: boolean, allowEmpty: boolean): string[] {
  let text = path;
  if (decode) {
    try {
      text = path.split('/').map((segment) => decodeURIComponent(segment)).join('/');
    } catch {
      throw invalidKey();
    }
  }
  const segments = text.split('/').filter((segment) => segment !== '');
  if (segments.length === 0 && !allowEmpty) throw invalidKey();
  for (const segment of segments) {
    if (segment === '.' || segment === '..' || segment.includes('\\') || CONTROL.test(segment)) throw invalidKey();
  }
  return segments;
}

/** A bucket id as it can appear in a key: non-empty, one segment, no control character. */
function checkBucket(bucket: string): void {
  if (bucket === '' || bucket === '.' || bucket === '..' || /[/\\]/.test(bucket) || CONTROL.test(bucket)) throw invalidKey();
}

function checkedKey(bucket: string, path: string): string {
  checkBucket(bucket);
  const key = `${bucket}/${path}`;
  if (utf8Length(key) > STORAGE_MAX_KEY_BYTES) throw invalidKey();
  return key;
}

/** The normalised path inside a bucket of a URL path (no bucket prefix, no leading or trailing slash); throws InvalidKey. */
export function objectPath(rawPath: string): string {
  return pathSegments(rawPath, true, false).join('/');
}

/** Normalised R2 key `<bucket>/<path>`; throws StorageError 400 'InvalidKey' (§4.10.2). */
export function objectKey(bucket: string, rawPath: string): string {
  return checkedKey(bucket, objectPath(rawPath));
}

/** The R2 key of an object name given literally (a JSON body, not a URL): the same checks without decoding. */
export function literalObjectKey(bucket: string, name: string): string {
  return checkedKey(bucket, pathSegments(name, false, false).join('/'));
}

/** A normalised folder prefix given literally in a JSON body ('' is the bucket root); throws InvalidKey. */
export function listPrefix(prefix: string): string {
  return pathSegments(prefix, false, true).join('/');
}

/** The last segment of a key (the file name). */
export function keyBaseName(key: string): string {
  const slash = key.lastIndexOf('/');
  return slash === -1 ? key : key.slice(slash + 1);
}
