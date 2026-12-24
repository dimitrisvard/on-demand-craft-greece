// The signed address of the review page (roadmap WP 7.5): '<order id>.<HMAC-SHA256, base64url>'. The key is derived from
// AGENT_APPROVAL_SECRET for this purpose alone, so a rating link opens nothing else.

import { UUID_RE } from '../../../shared/src/agent-api';
import type { OpsEnv } from '../env';
import { base64Url } from '../ports/p5';

export const REVIEW_LINK_INFO = 'microns-review-link-v1';
export const REVIEW_PATH = '/functions/v1/order-review';

async function hmacKey(secret: string): Promise<CryptoKey> {
  const text = new TextEncoder();
  const ikm = await crypto.subtle.importKey('raw', text.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: text.encode(REVIEW_LINK_INFO) }, ikm, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
}

export async function reviewToken(secret: string, orderId: string): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret), new TextEncoder().encode(orderId));
  return `${orderId}.${base64Url(new Uint8Array(mac))}`;
}

/** The order a token was made for, or null. */
export async function orderOfToken(secret: string | undefined, token: string): Promise<string | null> {
  const [orderId, sig, more] = token.split('.');
  if (!secret || more !== undefined || !UUID_RE.test(orderId ?? '') || !/^[A-Za-z0-9_-]{43}$/.test(sig ?? '')) return null;
  const mac = Uint8Array.from(atob(`${sig.replace(/-/g, '+').replace(/_/g, '/')}=`), (c) => c.charCodeAt(0));
  return (await crypto.subtle.verify('HMAC', await hmacKey(secret), mac, new TextEncoder().encode(orderId))) ? orderId : null;
}

/** The address of the page, without a rating. Throws without the secret: a mail with a dead link must not go out. */
export async function reviewUrl(env: Pick<OpsEnv, 'AGENT_APPROVAL_SECRET' | 'SITE_ORIGIN'>, orderId: string): Promise<string> {
  if (!env.AGENT_APPROVAL_SECRET) throw new Error('AGENT_APPROVAL_SECRET is not configured');
  return `${env.SITE_ORIGIN.replace(/\/+$/, '')}${REVIEW_PATH}?t=${await reviewToken(env.AGENT_APPROVAL_SECRET, orderId)}`;
}
