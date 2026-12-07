// Storage copy plan (PHASE7_SPEC.md §4.18 storage-copy.mjs, §4.10.2): every object of the export's storage manifest
// is copied to R2 `microns-storage` under the key `<bucket>/<name>`, the key the storage surface serves. A name the
// surface would not accept as a key is refused here (counted, never printed).
import { EXIT, ToolError } from './cli.mjs';

export const R2_BUCKET = 'microns-storage';
export const MAX_KEY_BYTES = 1024;

/** Why `<bucket>/<name>` is not a valid storage key (§4.10.2), or null when it is. */
export function keyProblem(bucket, name) {
  if (typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(bucket)) return 'bucket name';
  if (typeof name !== 'string' || name === '') return 'empty name';
  if (name.startsWith('/') || name.endsWith('/')) return 'leading or trailing slash';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(name)) return 'control character or backslash';
  if (name.split('/').some((s) => s === '' || s === '.' || s === '..')) return 'empty, . or .. segment';
  if (Buffer.byteLength(`${bucket}/${name}`, 'utf8') > MAX_KEY_BYTES) return 'key longer than 1,024 bytes';
  return null;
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
 * The copy plan: objects grouped by bucket (manifest order), each with its R2 object path and content type.
 * @param {{objects: Array<{bucket: string, name: string, size: number|null, mimetype: string|null, cache_control?: string|null}>}} manifest
 * @returns {{buckets: Map<string, object[]>, invalid: Map<string, number>}}
 */
export function storagePlan(manifest) {
  const buckets = new Map();
  const invalid = new Map();
  for (const o of manifest.objects ?? []) {
    const problem = keyProblem(o.bucket, o.name);
    if (problem) {
      invalid.set(String(o.bucket), (invalid.get(String(o.bucket)) ?? 0) + 1);
      continue;
    }
    if (!buckets.has(o.bucket)) buckets.set(o.bucket, []);
    buckets.get(o.bucket).push({
      bucket: o.bucket,
      name: o.name,
      objectPath: `${R2_BUCKET}/${o.bucket}/${o.name}`,
      size: o.size === null || o.size === undefined ? null : Number(o.size),
      contentType: typeof o.mimetype === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(o.mimetype) ? o.mimetype : 'application/octet-stream',
      cacheControl: typeof o.cache_control === 'string' && /^[\w=, -]{1,100}$/.test(o.cache_control) ? o.cache_control : null,
    });
  }
  return { buckets, invalid };
}

/** wrangler arguments of the upload and of the read-back of one object. */
export function r2Args(item, file, target) {
  const where = target.remote ? ['--remote', '--jurisdiction', 'eu'] : ['--local', ...(target.persistTo ? ['--persist-to', target.persistTo] : [])];
  const put = ['r2', 'object', 'put', item.objectPath, '--file', file, '--content-type', item.contentType, ...(item.cacheControl ? ['--cache-control', item.cacheControl] : []), ...where];
  const get = ['r2', 'object', 'get', item.objectPath, '--file', `${file}.back`, ...where];
  return { put, get };
}
