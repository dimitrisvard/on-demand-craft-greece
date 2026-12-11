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

export const DIRECT_UPLOAD_PREFIX = '/api/upload/';

/** Largest body this route accepts (the Workers request limit on the smallest plan is 100 MB). */
export const DIRECT_UPLOAD_MAX_BYTES = 100 * 1000 * 1000;

export interface UploadClaim {
  k: string;
  t: string;
  l: number | null;
  e: number;
}

export interface DirectUploadEnv {
  PRIVATE_FILES?: R2Bucket;
  R2_SECRET_ACCESS_KEY?: string;
}

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(`direct-upload:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function signUploadClaim(secret: string, claim: UploadClaim): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(claim)));
  return `${body}.${b64url(await hmac(secret, body))}`;
}

export async function verifyUploadClaim(secret: string, token: string, nowSec: number): Promise<UploadClaim | null> {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1 || token.length > 4096) return null;
  const body = token.slice(0, dot);
  let mac: Uint8Array;
  try {
    mac = fromB64url(token.slice(dot + 1));
  } catch {
    return null;
  }
  if (!sameBytes(mac, await hmac(secret, body))) return null;
  let claim: UploadClaim;
  try {
    claim = JSON.parse(new TextDecoder().decode(fromB64url(body))) as UploadClaim;
  } catch {
    return null;
  }
  if (typeof claim.k !== 'string' || claim.k === '' || typeof claim.t !== 'string' || typeof claim.e !== 'number') return null;
  if (claim.l !== null && !(typeof claim.l === 'number' && Number.isSafeInteger(claim.l) && claim.l >= 0)) return null;
  if (claim.e < nowSec) return null;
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
  const token = decodeURIComponent(new URL(request.url).pathname.slice(DIRECT_UPLOAD_PREFIX.length));
  const claim = await verifyUploadClaim(env.R2_SECRET_ACCESS_KEY.trim(), token, nowSec);
  if (!claim) return json(403, { error: 'invalid_token' });

  const type = request.headers.get('content-type') ?? 'application/octet-stream';
  if (type !== claim.t) return json(400, { error: 'content_type_mismatch' });
  const declared = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(declared) || declared < 0) return json(411, { error: 'length_required' });
  if (claim.l !== null && declared !== claim.l) return json(400, { error: 'content_length_mismatch' });
  if (declared > DIRECT_UPLOAD_MAX_BYTES) return json(413, { error: 'payload_too_large' });
  if (!request.body) return json(400, { error: 'empty_body' });

  const key = `rfq/${claim.k}`;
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
