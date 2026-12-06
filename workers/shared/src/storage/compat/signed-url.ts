// Signed object URLs: HS256 tokens with a key derived from AUTH_JWT_SECRET (PHASE7_SPEC.md §4.10.3).
//
// Token = JWT `{"alg":"HS256","typ":"JWT"}` . `{url: "<bucket>/<path>", iat, exp}` signed with
// HMAC-SHA256(AUTH_JWT_SECRET, 'storage-url-v1') as the key. The derived key separates these tokens from the access
// tokens signed with the secret itself: neither kind verifies as the other. A token is valid for exactly one object
// key and only until `exp`.

import { SIGNED_URL_MAX_SEC, SIGNED_URL_MIN_SEC, STORAGE_SIGNING_LABEL } from '../../data/constants';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const HEADER = { alg: 'HS256', typ: 'JWT' } as const;
const BASE64URL = /^[A-Za-z0-9_-]*$/;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(s: string): Uint8Array | null {
  if (!BASE64URL.test(s) || s.length % 4 === 1) return null;
  const padded = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function jsonPart(value: unknown): string {
  return base64UrlEncode(encoder.encode(JSON.stringify(value)));
}

function parsePart(s: string): unknown {
  const bytes = base64UrlDecode(s);
  if (bytes === null) return null;
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
}

// One derived key per isolate (the secret does not change while an isolate lives; a new value is a new isolate).
let cached: { secret: string; key: Promise<CryptoKey> } | null = null;

async function deriveKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const derived = await crypto.subtle.sign('HMAC', base, encoder.encode(STORAGE_SIGNING_LABEL));
  return crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function signingKey(secret: string): Promise<CryptoKey> {
  if (secret === '') throw new Error('storage signing secret is empty');
  if (cached === null || cached.secret !== secret) {
    const key = deriveKey(secret);
    key.catch(() => {
      if (cached?.key === key) cached = null;
    });
    cached = { secret, key };
  }
  return cached.key;
}

/** The token of a signed URL for `key`, valid for `expiresIn` seconds (1 … 604,800) from `nowSec`. */
export async function signObjectToken(secret: string, key: string, expiresIn: number, nowSec: number): Promise<string> {
  if (!Number.isSafeInteger(expiresIn) || expiresIn < SIGNED_URL_MIN_SEC || expiresIn > SIGNED_URL_MAX_SEC) {
    throw new RangeError('expiresIn out of range');
  }
  if (!Number.isSafeInteger(nowSec) || nowSec < 0) throw new RangeError('nowSec is not a time');
  const signingInput = `${jsonPart(HEADER)}.${jsonPart({ url: key, iat: nowSec, exp: nowSec + expiresIn })}`;
  const mac = await crypto.subtle.sign('HMAC', await signingKey(secret), encoder.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(new Uint8Array(mac))}`;
}

/**
 * 'ok' when `token` was signed by `signObjectToken` with the same secret for exactly `key` and has not expired;
 * 'expired' for such a token at or after its `exp`; 'invalid' for anything else (other key, other secret, altered
 * token, another algorithm, a malformed value).
 */
export async function verifyObjectToken(secret: string, token: string, key: string, nowSec: number): Promise<'ok' | 'invalid' | 'expired'> {
  if (secret === '') return 'invalid';
  const parts = token.split('.');
  if (parts.length !== 3) return 'invalid';
  const header = parsePart(parts[0]) as { alg?: unknown; typ?: unknown } | null;
  if (header === null || typeof header !== 'object' || header.alg !== HEADER.alg) return 'invalid';
  const signature = base64UrlDecode(parts[2]);
  if (signature === null || signature.byteLength !== 32) return 'invalid';
  const valid = await crypto.subtle.verify('HMAC', await signingKey(secret), signature, encoder.encode(`${parts[0]}.${parts[1]}`));
  if (!valid) return 'invalid';
  const payload = parsePart(parts[1]) as { url?: unknown; iat?: unknown; exp?: unknown } | null;
  if (payload === null || typeof payload !== 'object') return 'invalid';
  const { url, iat, exp } = payload;
  if (typeof url !== 'string' || url !== key) return 'invalid';
  if (typeof iat !== 'number' || typeof exp !== 'number' || !Number.isSafeInteger(iat) || !Number.isSafeInteger(exp)) return 'invalid';
  if (exp - iat < SIGNED_URL_MIN_SEC || exp - iat > SIGNED_URL_MAX_SEC) return 'invalid';
  return nowSec >= exp ? 'expired' : 'ok';
}
