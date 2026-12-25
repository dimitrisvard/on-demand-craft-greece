// The one way in for files of customers (roadmap WP 2.6): the kind is decided from the bytes, a photo loses its hidden data,
// and the object gets the content type of that kind. Used by both Workers; rules in workers/site/src/api/checked-upload.ts
// and ./pictures.ts. The caller has checked who may upload, how much and where, and reads the bytes with
// ./picture-memory.ts (takeMemory, readBody).

import { cleanPicture, kindOfContent, pictureBody, PICTURE_TYPES, type ContentKind } from './pictures';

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
