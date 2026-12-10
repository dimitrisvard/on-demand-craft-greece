// Storage copy plan (PHASE7_SPEC.md §4.18 storage-copy.mjs, §4.10.2): every object of the export's storage manifest
// is copied to R2 `microns-storage` under the key the storage surface serves for its name: `<bucket>/<path>`, where
// the path is the name with empty segments dropped (the surface's rule for a literal name, workers/shared
// src/storage/compat/keys.ts literalObjectKey). A name the surface refuses, a name the copy cannot send through
// wrangler unchanged, or two names that give the same key, are not copied (counted, never printed).
import { EXIT, ToolError } from './cli.mjs';

export const R2_BUCKET = 'microns-storage';
export const MAX_KEY_BYTES = 1024;
export const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

// C0 and C1 control characters and DEL (refused by the storage surface).
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

// Characters an R2 key cannot carry through `wrangler r2 object put|get --remote`: wrangler appends the key to the
// API request URL without encoding it, so `?` would start a query, `#` a fragment, and `%` an escape the API decodes.
// Put and read-back use the same URL, so the read-back cannot detect the changed key: such names are refused instead.
// A space or a non-ASCII character reaches the API percent-encoded by the URL parser (the bytes encodeURIComponent
// gives, the form wrangler's KV commands send keys in), so it is kept; the URL parser trims a trailing space, so a key
// that ends in one is refused.
const NOT_SENDABLE = /[?#%]/;
// wrangler splits `<bucket>/<key>` with a pattern whose `.` stops at a line terminator, so the key it uses (for put
// and read-back alike) ends before a U+2028 or U+2029: a name with one is refused. CR and LF are control characters.
const LINE_SEPARATOR = /[\u2028\u2029]/;

/**
 * The storage key of an object name, as the storage surface derives it from a literal name: leading, trailing and
 * repeated slashes are dropped; an empty path, a `.` or `..` segment, a backslash, a control character or a key over
 * 1,024 bytes is refused. A `?`, `#` or `%`, a U+2028 or U+2029, and a key that ends in a space, are refused too:
 * wrangler cannot send them unchanged. Bucket ids are the registry's form (lower case, digits and hyphens).
 * @returns {{key: string, problem: null} | {key: null, problem: string}}
 */
export function storageKey(bucket, name) {
  const refuse = (problem) => ({ key: null, problem });
  if (typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(bucket)) return refuse('bucket name');
  if (typeof name !== 'string') return refuse('empty name');
  const segments = name.split('/').filter((s) => s !== '');
  if (!segments.length) return refuse('empty name');
  if (segments.some((s) => s === '.' || s === '..')) return refuse('. or .. segment');
  if (segments.some((s) => s.includes('\\') || CONTROL.test(s))) return refuse('control character or backslash');
  if (segments.some((s) => NOT_SENDABLE.test(s))) return refuse('?, # or %');
  if (segments.some((s) => LINE_SEPARATOR.test(s))) return refuse('line or paragraph separator');
  const key = `${bucket}/${segments.join('/')}`;
  if (key.endsWith(' ')) return refuse('trailing space');
  if (Buffer.byteLength(key, 'utf8') > MAX_KEY_BYTES) return refuse('key longer than 1,024 bytes');
  return { key, problem: null };
}

/** Why `<bucket>/<name>` gives no storage key (§4.10.2), or null when it gives one. */
export function keyProblem(bucket, name) {
  return storageKey(bucket, name).problem;
}

/**
 * The Content-Type an object is stored with: the source value when it is a valid media type and can be sent as a
 * header as it is (visible ASCII, at most 255 characters; parameters such as a charset are kept, as the surface serves
 * the stored value); else its essence (the part before `;`); else application/octet-stream.
 */
export function contentTypeOf(mimetype) {
  if (typeof mimetype !== 'string') return DEFAULT_CONTENT_TYPE;
  const value = mimetype.trim();
  const essence = value.split(';')[0].trim();
  // Type and subtype start with a letter or digit (RFC 6838), so the value is never read as a wrangler option.
  if (!/^[A-Za-z0-9][\w.+-]*\/[A-Za-z0-9][\w.+-]*$/.test(essence)) return DEFAULT_CONTENT_TYPE;
  return value.length <= 255 && /^[\x20-\x7e]+$/.test(value) ? value : essence;
}

/** `P7_STORAGE_URL`: an https origin (the source project). */
export function storageOrigin(value) {
  if (!value) throw new ToolError(EXIT.REFUSED, 'P7_STORAGE_URL is not set');
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new ToolError(EXIT.REFUSED, 'P7_STORAGE_URL must be an https origin');
  }
  if (u.protocol !== 'https:' || (u.pathname !== '/' && u.pathname !== '') || u.search || u.username || u.password) {
    throw new ToolError(EXIT.REFUSED, 'P7_STORAGE_URL must be an https origin without a path');
  }
  return u.origin;
}

/**
 * Request headers of an authenticated download with the source key: always `apikey`; `Authorization: Bearer` only for
 * a JWT-shaped key (three base64url segments), because the gateway reads a non-JWT secret key from `apikey` alone.
 */
export function downloadHeaders(key) {
  const headers = { apikey: key };
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) headers.Authorization = `Bearer ${key}`;
  return headers;
}

/** The authenticated download URL of one object (each path segment encoded once). */
export function downloadUrl(origin, bucket, name) {
  return `${origin}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${name.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * The copy plan: objects grouped by bucket (manifest order), each with its R2 object path (the storage key) and
 * content type. `invalid` counts per bucket the names the surface refuses; `collisions` the names whose key another
 * name of the manifest also gives (none of them is copied: either object could be the one a row means).
 * @param {{objects: Array<{bucket: string, name: string, size: number|null, mimetype: string|null, cache_control?: string|null}>}} manifest
 * @returns {{buckets: Map<string, object[]>, invalid: Map<string, number>, collisions: Map<string, number>}}
 */
export function storagePlan(manifest) {
  const invalid = new Map();
  const collisions = new Map();
  const bump = (m, bucket) => m.set(String(bucket), (m.get(String(bucket)) ?? 0) + 1);
  const planned = [];
  const perKey = new Map();
  for (const o of manifest.objects ?? []) {
    const { key } = storageKey(o.bucket, o.name);
    if (key === null) {
      bump(invalid, o.bucket);
      continue;
    }
    perKey.set(key, (perKey.get(key) ?? 0) + 1);
    planned.push({ o, key });
  }
  const buckets = new Map();
  for (const { o, key } of planned) {
    if (perKey.get(key) > 1) {
      bump(collisions, o.bucket);
      continue;
    }
    if (!buckets.has(o.bucket)) buckets.set(o.bucket, []);
    buckets.get(o.bucket).push({
      bucket: o.bucket,
      name: o.name,
      objectPath: `${R2_BUCKET}/${key}`,
      size: o.size === null || o.size === undefined ? null : Number(o.size),
      contentType: contentTypeOf(o.mimetype),
      cacheControl: typeof o.cache_control === 'string' && /^[\w=, -]{1,100}$/.test(o.cache_control) ? o.cache_control : null,
    });
  }
  return { buckets, invalid, collisions };
}

/** wrangler arguments of the upload and of the read-back of one object. */
export function r2Args(item, file, target) {
  const where = target.remote ? ['--remote', '--jurisdiction', 'eu'] : ['--local', ...(target.persistTo ? ['--persist-to', target.persistTo] : [])];
  const put = ['r2', 'object', 'put', item.objectPath, '--file', file, '--content-type', item.contentType, ...(item.cacheControl ? ['--cache-control', item.cacheControl] : []), ...where];
  const get = ['r2', 'object', 'get', item.objectPath, '--file', `${file}.back`, ...where];
  return { put, get };
}
