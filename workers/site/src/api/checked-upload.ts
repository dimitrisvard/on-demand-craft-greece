// Files the Worker reads before it stores or shows them (roadmap WP 2.6, flag quote.sketch_upload).
//
//   storeChecked(bucket, { key, bytes, accept, overwrite? })   decides the kind from the bytes, removes the hidden data of
//        a photo and writes the object with the content type of that kind. The caller reads the bytes with ./picture-memory.ts
//        (takeMemory, readBody), as ./direct-upload.ts does. The one way in for uploads of a new page or
//        endpoint that takes sketches, photos, drawings or CAD files (WP 10.1, 10.6, 10.7); the caller has checked who may
//        upload, how much and where.
//   pictureUrl(secret, origin, key, expires)                    a link to one stored picture, GET /api/picture/<token>
//   handlePicture(request, env)                                 answers it; null for a wrong or expired token; 503 when
//        the store does not answer or too many pictures are open
//
// Rules
//   - Position, device and time leave a photo BEFORE it is stored, so nobody and no copy or backup ever has them.
//   - A picture is cleaned again when it is shown: photos from before this check, and those that came by e-mail or from
//     staff, lose their hidden data on this way as well.
//   - The link answers with a type fixed by the bytes, nosniff and a sandbox policy. HEIC, which most browsers do not
//     show, and everything that is not a picture is an attachment.
//   - Nothing here logs a key, a token or a name; the router leaves the token out of its own error line.

import { cleanPicture, kindOfContent, pictureBody, PICTURE_TYPES, type ContentKind, type PictureKind } from '../../../shared/src/storage/pictures';
import { MAX_CHECKED_BYTES, readBody, takeMemory } from './picture-memory';
import { signClaim, verifyClaim } from './signed-claim';

export const PICTURE_PATH = '/api/picture/';
export const PICTURE_KINDS: readonly ContentKind[] = ['jpeg', 'png', 'webp', 'heic'];

const TYPES: Readonly<Record<ContentKind, string>> = { ...PICTURE_TYPES, pdf: 'application/pdf', step: 'model/step', dxf: 'image/vnd.dxf' };

export type StoredUpload =
  | { ok: true; kind: ContentKind; type: string; size: number }
  | { ok: false; status: 409 | 413 | 415; error: 'exists' | 'payload_too_large' | 'content_not_accepted' };

export async function storeChecked(
  bucket: Pick<R2Bucket, 'put'>,
  i: { key: string; bytes: Uint8Array; accept: readonly ContentKind[]; overwrite?: boolean },
): Promise<StoredUpload> {
  const kind = kindOfContent(i.bytes);
  if (kind === null || !i.accept.includes(kind)) return { ok: false, status: 415, error: 'content_not_accepted' };
  let chunks = [i.bytes];
  if (PICTURE_KINDS.includes(kind)) {
    const picture = cleanPicture(i.bytes);
    if (!picture.ok) return picture.error === 'too_large' ? { ok: false, status: 413, error: 'payload_too_large' } : { ok: false, status: 415, error: 'content_not_accepted' };
    chunks = picture.chunks;
  }
  const size = chunks.reduce((n, c) => n + c.length, 0);
  // R2 wants the length of a stream beforehand. Node (unit tests) has no FixedLengthStream.
  const Fixed = (globalThis as { FixedLengthStream?: typeof FixedLengthStream }).FixedLengthStream;
  const stop = new AbortController();
  let body: ReadableStream<Uint8Array> = pictureBody(chunks);
  let piping: Promise<unknown> = Promise.resolve();
  if (Fixed) {
    const fixed = new Fixed(size);
    // Watched from the start: a refused write leaves the pipe unread, and nobody else would catch its end.
    piping = body.pipeTo(fixed.writable, { signal: stop.signal }).catch(() => undefined);
    body = fixed.readable;
  }
  let written: unknown;
  try {
    written = await bucket.put(i.key, body, { httpMetadata: { contentType: TYPES[kind] }, ...(i.overwrite ? {} : { onlyIf: { etagDoesNotMatch: '*' } }) });
  } finally {
    stop.abort();
    await piping;
  }
  return written === null ? { ok: false, status: 409, error: 'exists' } : { ok: true, kind, type: TYPES[kind], size };
}

interface PictureClaim {
  /** Key without the prefix 'rfq/', as in rfq_files.file_path. */
  k: string;
  e: number;
}

const LABEL = 'picture-view';

export async function pictureUrl(secret: string, origin: string, key: string, expires: number): Promise<string> {
  return `${origin}${PICTURE_PATH}${await signClaim(LABEL, secret, { k: key, e: expires } satisfies PictureClaim)}`;
}

/** Headers of an uploaded picture (rules in the header); kind null = not a picture. */
export function pictureHeaders(kind: PictureKind | null, name: string): Record<string, string> {
  const inline = kind !== null && kind !== 'heic';
  return {
    'Content-Type': kind === null ? 'application/octet-stream' : PICTURE_TYPES[kind],
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
    'Cache-Control': 'private, max-age=600',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  };
}

export async function handlePicture(
  request: Request,
  env: { PRIVATE_FILES?: R2Bucket; R2_SECRET_ACCESS_KEY?: string },
  nowSec = Math.floor(Date.now() / 1000),
): Promise<Response | null> {
  if ((request.method !== 'GET' && request.method !== 'HEAD') || !env.PRIVATE_FILES || !env.R2_SECRET_ACCESS_KEY) return null;
  const claim = await verifyClaim<PictureClaim>(LABEL, env.R2_SECRET_ACCESS_KEY.trim(), new URL(request.url).pathname.slice(PICTURE_PATH.length), nowSec);
  if (!claim || typeof claim.k !== 'string') return null;
  const none = (status: 404 | 503) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  const object = await env.PRIVATE_FILES.get(`rfq/${claim.k}`).catch(() => undefined);
  if (!object) return none(object === null ? 404 : 503);
  const release = object.size > MAX_CHECKED_BYTES ? null : await takeMemory(object.size);
  if (!release) {
    await object.body.cancel().catch(() => undefined);
    return none(object.size > MAX_CHECKED_BYTES ? 404 : 503);
  }
  const bytes = await readBody(object.body, object.size);
  if (!bytes) {
    release();
    return none(503);
  }
  const picture = cleanPicture(bytes);
  const headers = pictureHeaders(picture.ok ? picture.kind : null, claim.k.slice(claim.k.lastIndexOf('/') + 1));
  const size = picture.ok ? picture.size : bytes.length;
  if (request.method === 'HEAD') release();
  return new Response(request.method === 'HEAD' ? null : pictureBody(picture.ok ? picture.chunks : [bytes], release), { headers: { ...headers, 'Content-Length': String(size) } });
}
