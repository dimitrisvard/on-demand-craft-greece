// Signed, short-lived tokens in an address of this Worker: <base64url JSON claim>.<base64url HMAC-SHA256>. Used by the
// upload fallback (./direct-upload.ts) and the links to uploaded pictures (./checked-upload.ts). A claim is readable, not
// secret; nobody can change it or make one. Whoever has the address has the right, so no log line holds a token: write a
// path with pathForLog().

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

async function hmac(label: string, secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(`${label}:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** A path for a log line, without the token of an upload, a picture, a file (./file-view.ts), an answer link of a quote (./quote-reason.ts), a case study (./case-study.ts)
 *  or a partner's cost page (../partner-cost.ts). */
export const pathForLog = (pathname: string): string => pathname.replace(/^(\/+api\/+(?:upload|picture|file|quote-reason|case-study)\/|\/+partner\/+cost\/).+$/is, '$1<token>');

/** `<payload>.<mac>` of a claim; `label` keeps the tokens of one use out of every other. */
export async function signClaim(label: string, secret: string, claim: object): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(claim)));
  return `${body}.${b64url(await hmac(label, secret, body))}`;
}

/** The claim of a token with a valid signature that has not expired (field e, epoch seconds), or null. */
export async function verifyClaim<T extends { e: number }>(label: string, secret: string, token: string, nowSec: number): Promise<T | null> {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1 || token.length > 4096) return null;
  const body = token.slice(0, dot);
  let mac: Uint8Array;
  try {
    mac = fromB64url(token.slice(dot + 1));
  } catch {
    return null;
  }
  if (!sameBytes(mac, await hmac(label, secret, body))) return null;
  let claim: T;
  try {
    claim = JSON.parse(new TextDecoder().decode(fromB64url(body))) as T;
  } catch {
    return null;
  }
  return typeof claim.e === 'number' && claim.e >= nowSec ? claim : null;
}
