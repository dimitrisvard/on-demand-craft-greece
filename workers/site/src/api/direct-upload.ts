// Same-origin upload fallback (docs/rebuild/PLAN.md Phase 1, item 1).
//
// The browser uploads RFQ files with the presigned R2 PUT URL that /api/s3 presign-upload returns. That URL is on
// R2's own host, so it works only while the bucket's CORS rule lists the site origin. When that rule is missing or
// wrong the browser's PUT fails before it is sent and the file is lost. presign-upload therefore also returns
// `fallbackUrl`, a path on the site itself (`/api/upload/<token>`), and the browser retries there once.
//
// The token is issued only after presign-upload's own checks (gate, file type, size, no overwrite, per-folder limit)
// have passed, and it binds exactly what was checked:
//   <base64url JSON {k: key, t: content type, l: content length | null, e: expiry (epoch s)}>.<base64url HMAC-SHA256>
// keyed with R2_SECRET_ACCESS_KEY, which only this Worker holds. The PUT must carry that content type and, when l is
// set, exactly l bytes; the object is written to R2 at `rfq/<key>` through the PRIVATE_FILES binding and never
// overwrites an existing object. Expiry equals the presigned URL's (UPLOAD_EXPIRES_SEC).
//
// A sketch or photo (roadmap WP 2.6, quote.sketch_upload on) comes here at once and not to R2's own address, because
// the Worker has to read it: its claim has p: 1, the bytes decide what it is, its hidden data is removed, and only then
// it is stored (./checked-upload.ts). At most MAX_CHECKED_BYTES, and only while there is room (./picture-memory.ts), else 503. 415 content_not_accepted for everything that is not a picture. o: 1 lets staff
// replace a file, as their presigned URLs do.

import { PICTURE_KINDS, storeChecked } from './checked-upload';
import { MAX_CHECKED_BYTES, readBody, takeMemory } from './picture-memory';
import { signClaim, verifyClaim } from './signed-claim';

export const DIRECT_UPLOAD_PREFIX = '/api/upload/';

/** Largest body this route accepts (the Workers request limit on the smallest plan is 100 MB). */
export const DIRECT_UPLOAD_MAX_BYTES = 100 * 1000 * 1000;

export interface UploadClaim {
  k: string;
  t: string;
  l: number | null;
  e: number;
  /** 1 = a picture: checked and cleaned before it is stored. */
  p?: 1;
  /** 1 = may replace an existing object (pictures only). */
  o?: 1;
}

export interface DirectUploadEnv {
  PRIVATE_FILES?: R2Bucket;
  R2_SECRET_ACCESS_KEY?: string;
}

const LABEL = 'direct-upload';

export const signUploadClaim = (secret: string, claim: UploadClaim): Promise<string> => signClaim(LABEL, secret, claim);

export async function verifyUploadClaim(secret: string, token: string, nowSec: number): Promise<UploadClaim | null> {
  const claim = await verifyClaim<UploadClaim>(LABEL, secret, token, nowSec);
  if (!claim || typeof claim.k !== 'string' || claim.k === '' || typeof claim.t !== 'string') return null;
  if (claim.l !== null && !(typeof claim.l === 'number' && Number.isSafeInteger(claim.l) && claim.l >= 0)) return null;
  return claim;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function handleDirectUpload(request: Request, env: DirectUploadEnv, nowSec = Math.floor(Date.now() / 1000)): Promise<Response> {
  if (request.method !== 'PUT') return json(405, { error: 'method_not_allowed' });
  if (!env.PRIVATE_FILES || !env.R2_SECRET_ACCESS_KEY) return json(500, { error: 'not_configured' });
  // A token has no character that is ever escaped.
  const token = new URL(request.url).pathname.slice(DIRECT_UPLOAD_PREFIX.length);
  const claim = await verifyUploadClaim(env.R2_SECRET_ACCESS_KEY.trim(), token, nowSec);
  if (!claim) return json(403, { error: 'invalid_token' });

  const type = request.headers.get('content-type') ?? 'application/octet-stream';
  if (type !== claim.t) return json(400, { error: 'content_type_mismatch' });
  const declared = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(declared) || declared < 0) return json(411, { error: 'length_required' });
  if (claim.l !== null && declared !== claim.l) return json(400, { error: 'content_length_mismatch' });
  if (declared > (claim.p ? MAX_CHECKED_BYTES : DIRECT_UPLOAD_MAX_BYTES)) return json(413, { error: 'payload_too_large' });
  if (!request.body) return json(400, { error: 'empty_body' });

  const key = `rfq/${claim.k}`;
  if (claim.p) {
    // Asked before the body is read: the same address used again costs nothing.
    if (claim.o !== 1 && (await env.PRIVATE_FILES.head(key)) !== null) return json(409, { error: 'exists' });
    const release = await takeMemory(declared);
    if (!release) return json(503, { error: 'busy' });
    try {
      const bytes = await readBody(request.body, declared);
      if (!bytes) return json(400, { error: 'content_length_mismatch' });
      const stored = await storeChecked(env.PRIVATE_FILES, { key, bytes, accept: PICTURE_KINDS, overwrite: claim.o === 1 });
      return stored.ok ? json(200, { key: claim.k, type: stored.type, size: stored.size }) : json(stored.status, { error: stored.error });
    } finally {
      release();
    }
  }
  // workerd: FixedLengthStream gives R2 the length and fails the write when the body is shorter or longer. Node (unit
  // tests) has no FixedLengthStream; the body is passed as it is there.
  const Fixed = (globalThis as { FixedLengthStream?: typeof FixedLengthStream }).FixedLengthStream;
  let body: ReadableStream<Uint8Array> = request.body;
  let piping: Promise<void> = Promise.resolve();
  if (Fixed) {
    const fixed = new Fixed(declared);
    piping = request.body.pipeTo(fixed.writable);
    body = fixed.readable;
  }
  const written = await env.PRIVATE_FILES.put(key, body, {
    httpMetadata: { contentType: type },
    onlyIf: { etagDoesNotMatch: '*' },
  });
  await piping.catch(() => undefined);
  if (written === null) return json(409, { error: 'exists' });
  return json(200, { key: claim.k });
}
