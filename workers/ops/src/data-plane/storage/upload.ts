// Multipart and raw uploads (PHASE7_SPEC.md §4.10.3): POST /storage/v1/object/<bucket>/<path>.
//
// The body is either multipart/form-data as storage-js sends a Blob (field `cacheControl`, the file in the part with
// the empty name) or the raw bytes (type from Content-Type, `Cache-Control: max-age=<n>`). Checks in order: bucket,
// key, the bucket's upload rule (overwrite with `x-upsert: true`), size limit (413, also enforced while reading a
// body without a declared length), type list (415). Without `x-upsert: true` an existing key is refused
// atomically by a conditional put (400 Duplicate). Objects record their content type, `max-age`, the uploader
// (`owner`: user id or `service`) and their id.
//
// A multipart body is parsed by storage/compat/multipart.ts, never by the platform FormData parser, so the part with
// the empty name is read the same way in every runtime. The file is the part with the empty name, else the first
// part with a filename; its type is the part's Content-Type (lower case; application/octet-stream when it has none).
// `cacheControl` is read from a field part of that name of at most 64 bytes; a `metadata` part is accepted and not
// stored. A malformed body answers 400 InvalidRequest. The form is held in memory once (objects.ts readCappedBytes);
// every part is a view into it.

import { mediaTypeEssence } from '../../../../shared/src/storage/compat/headers';
import type { BucketRule } from '../../../../shared/src/storage/compat/buckets';
import { objectKey, objectPath, StorageError } from '../../../../shared/src/storage/compat/keys';
import { MultipartError, multipartBoundary, parseMultipart, partText, type MultipartPart } from '../../../../shared/src/storage/compat/multipart';
import { declaredLength, invalidRequest, jsonResponse, readCappedBytes, type StorageCall } from './objects';

/** Room for the multipart boundaries, the `cacheControl` field and the part headers. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';
const DEFAULT_CACHE_SECONDS = '3600';
const MAX_CONTENT_TYPE_LENGTH = 255;
/** Longest `cacheControl` field that is read; a longer one is not a number of seconds and gives the default. */
const MAX_CACHE_FIELD_BYTES = 64;
const MEDIA_TYPE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/;
const UNREADABLE_MULTIPART = 'The multipart body could not be read';

interface UploadBody {
  value: ReadableStream | Uint8Array;
  size: number;
  contentType: string;
  cacheSeconds: string;
}

function denied(): StorageError {
  return new StorageError(403, '403', 'Unauthorized', 'new row violates row-level security policy');
}

function tooLarge(): StorageError {
  return new StorageError(413, '413', 'Payload too large', 'The object exceeded the maximum allowed size');
}

function duplicate(): StorageError {
  return new StorageError(400, '409', 'Duplicate', 'The resource already exists');
}

function cacheSeconds(value: unknown): string {
  return typeof value === 'string' && /^\d{1,9}$/.test(value.trim()) ? String(Number(value.trim())) : DEFAULT_CACHE_SECONDS;
}

function cacheSecondsFromHeader(value: string | null): string {
  const m = value === null ? null : /^\s*max-age=(\d{1,9})\s*$/i.exec(value);
  return m ? String(Number(m[1])) : DEFAULT_CACHE_SECONDS;
}

/** The file of a storage-js form: the part with the empty name, else the first part with a filename. */
function filePart(parts: readonly MultipartPart[]): MultipartPart | null {
  return parts.find((p) => p.name === '') ?? parts.find((p) => p.filename !== null) ?? null;
}

/** The type of the file part: its Content-Type in lower case when that is printable ASCII (checkType refuses the rest). */
function partType(part: MultipartPart): string {
  const type = part.contentType;
  if (type === null || type === '') return DEFAULT_CONTENT_TYPE;
  return /^[\x20-\x7e]+$/.test(type) ? type.toLowerCase() : type;
}

/** The `cacheControl` field: the first part of that name, when it is a field (no filename) of at most MAX_CACHE_FIELD_BYTES. */
function cacheField(parts: readonly MultipartPart[]): string | undefined {
  const part = parts.find((p) => p.name === 'cacheControl');
  return part !== undefined && part.filename === null && part.body.byteLength <= MAX_CACHE_FIELD_BYTES ? partText(part) : undefined;
}

async function readBody(request: Request, maxBytes: number): Promise<UploadBody> {
  const contentType = request.headers.get('content-type') ?? '';
  const declared = declaredLength(request);
  if (mediaTypeEssence(contentType) === 'multipart/form-data') {
    // The whole form is read up to the limit first (413 before any other answer, as for raw bodies).
    const bytes = await readCappedBytes(request, maxBytes + MULTIPART_OVERHEAD_BYTES, tooLarge);
    const boundary = multipartBoundary(contentType);
    if (boundary === null) throw invalidRequest(UNREADABLE_MULTIPART);
    let parts: MultipartPart[];
    try {
      parts = parseMultipart(bytes, boundary);
    } catch (e) {
      if (e instanceof MultipartError) throw invalidRequest(UNREADABLE_MULTIPART);
      throw e;
    }
    const file = filePart(parts);
    if (file === null) throw invalidRequest('The request holds no file');
    // The form is held once: the parts are views into the form bytes, and R2 stores exactly the file view's bytes.
    return { value: file.body, size: file.body.byteLength, contentType: partType(file), cacheSeconds: cacheSeconds(cacheField(parts)) };
  }
  const type = contentType.trim() || DEFAULT_CONTENT_TYPE;
  const cache = cacheSecondsFromHeader(request.headers.get('cache-control'));
  if (declared !== null) {
    if (declared > maxBytes) throw tooLarge();
    // A body of declared length streams into R2, which takes exactly that many bytes.
    return { value: request.body ?? new Uint8Array(0), size: declared, contentType: type, cacheSeconds: cache };
  }
  const bytes = await readCappedBytes(request, maxBytes, tooLarge);
  return { value: bytes, size: bytes.byteLength, contentType: type, cacheSeconds: cache };
}

/** A content type outside the bucket's list, or not a media type at all → 415. */
function checkType(rule: BucketRule, contentType: string): void {
  const essence = mediaTypeEssence(contentType);
  const wellFormed = contentType.length <= MAX_CONTENT_TYPE_LENGTH && /^[\x20-\x7e]*$/.test(contentType) && MEDIA_TYPE.test(essence);
  if (wellFormed && (rule.mimeTypes === null || rule.mimeTypes.includes(essence))) return;
  throw new StorageError(415, '415', 'invalid_mime_type', wellFormed ? `mime type ${essence} is not supported` : 'mime type is not supported');
}

export async function handleUpload(call: StorageCall, bucketSegment: string, rawPath: string): Promise<Response> {
  const rule = await call.bucket(bucketSegment);
  const path = objectPath(rawPath);
  const key = objectKey(rule.id, rawPath);
  const upsert = (call.request.headers.get('x-upsert') ?? '').trim().toLowerCase() === 'true';
  if (!(await call.allowed(rule, upsert ? 'overwrite' : 'upload', path))) throw denied();
  const store = call.store();
  const body = await readBody(call.request, rule.maxBytes);
  if (body.size > rule.maxBytes) throw tooLarge();
  checkType(rule, body.contentType);
  const id = call.uuid();
  const options: R2PutOptions = {
    httpMetadata: { contentType: body.contentType, cacheControl: `max-age=${body.cacheSeconds}` },
    customMetadata: { owner: call.owner, id },
  };
  if (!upsert) options.onlyIf = { etagDoesNotMatch: '*' };
  const written: R2Object | null = await store.put(key, body.value, options);
  if (written === null) throw duplicate();
  return jsonResponse(200, { Id: id, Key: key });
}
