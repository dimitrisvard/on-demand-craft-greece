// Access and refresh tokens and the small crypto helpers of the auth surface (PHASE7_SPEC.md §4.9.2, F7-15).
//
// Rules
//   - Access tokens: signAccessToken / verifyAccessToken of workers/shared/src/auth/session-token.ts (jose from
//     workers/shared), so ops and site sign and verify with one implementation.
//   - Refresh token = `<id>.<mac>`: `id` 16 random bytes, `mac` = HMAC-SHA256(AUTH_JWT_SECRET, 'rt:' + id), both
//     base64url without padding. D1 stores the id and the SHA-256 (hex) of the whole token, never the token, so a
//     child token can be returned again within the reuse grace by recomputing its MAC.
//   - One-time tokens (recovery, link): 32 random bytes, base64url; D1 stores the SHA-256 (hex) only.
//   - Timestamps written by the auth surface are canonical (F7-9): `YYYY-MM-DDTHH:MM:SS[.f]+00:00` in UTC, millisecond
//     precision, trailing zeros trimmed (the form of codec.ts nowCanonical).

const encoder = new TextEncoder();

const REFRESH_ID_BYTES = 16;
const REFRESH_TOKEN_RE = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;
const ONE_TIME_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Canonical timestamp of a Date (F7-9). */
export function canonicalNow(d: Date): string {
  const iso = d.toISOString(); // YYYY-MM-DDTHH:MM:SS.mmmZ
  const fraction = iso.slice(20, 23).replace(/0+$/, '');
  return `${iso.slice(0, 19)}${fraction ? `.${fraction}` : ''}+00:00`;
}

/** Seconds since the epoch. */
export function epochSeconds(d: Date): number {
  return Math.floor(d.getTime() / 1000);
}

/** Seconds since the epoch of a stored canonical timestamp; null when it does not parse. */
export function timestampSeconds(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomBase64url(byteLength: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  let hex = '';
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/** Constant-time comparison of two strings (length differences return false at once). */
export function timingSafeEqualText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** `<id>.<mac>` for a refresh-token id (F7-15). */
export async function refreshTokenFor(secret: string, id: string): Promise<string> {
  return `${id}.${base64url(await hmacSha256(secret, `rt:${id}`))}`;
}

export interface NewRefreshToken { id: string; token: string; sha256: string }

export async function newRefreshToken(secret: string): Promise<NewRefreshToken> {
  const id = randomBase64url(REFRESH_ID_BYTES);
  const token = await refreshTokenFor(secret, id);
  return { id, token, sha256: await sha256Hex(token) };
}

/** The id of a well-formed refresh token whose MAC matches; null otherwise. */
export async function parseRefreshToken(secret: string, token: unknown): Promise<{ id: string; sha256: string } | null> {
  if (typeof token !== 'string') return null;
  const match = REFRESH_TOKEN_RE.exec(token);
  if (!match) return null;
  const expected = await refreshTokenFor(secret, match[1]);
  if (!timingSafeEqualText(expected, token)) return null;
  return { id: match[1], sha256: await sha256Hex(token) };
}

/** A one-time token (recovery, link): 32 random bytes, base64url, and the SHA-256 that D1 stores. */
export async function newOneTimeToken(): Promise<{ token: string; sha256: string }> {
  const token = randomBase64url(32);
  return { token, sha256: await sha256Hex(token) };
}

/** True for a string with the shape of a one-time token (checked before hashing a query value). */
export function isOneTimeTokenShape(value: unknown): value is string {
  return typeof value === 'string' && ONE_TIME_TOKEN_RE.test(value);
}
