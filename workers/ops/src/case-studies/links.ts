// The signed link to the answer page of one case study (roadmap WP 7.4), as the answer links of outcomes/links.ts.
//
//   token   '<case study id>.<expiry, unix seconds>.<sig>'
//   sig     base64url(HMAC-SHA256(K, '<first two parts>')), K = HKDF-SHA256 of AGENT_APPROVAL_SECRET (empty salt, info
//           LINK_INFO), so a signature made for another purpose never fits here
// The token names nobody. After the expiry a yes can no longer be given, but a consent can still be taken back.

import { CASE_STUDY_PATH } from '../../../shared/src/business/case-studies';
import { need } from '../agents/config';
import type { OpsEnv } from '../env';
import { base64Url } from '../ports/p5';

export const LINK_INFO = 'microns-case-study-v1';
export const LINK_DAYS = 90;
const TOKEN_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{10})\.([A-Za-z0-9_-]{43})$/;

async function linkKey(secret: string): Promise<CryptoKey> {
  const text = new TextEncoder();
  const ikm = await crypto.subtle.importKey('raw', text.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: text.encode(LINK_INFO) }, ikm, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
}

/** The same study and start always give the same link, so a repeated attempt sends the same mail. */
export async function caseStudyLink(env: OpsEnv, studyId: string, from: Date): Promise<string> {
  need(env, 'AGENT_APPROVAL_SECRET');
  const signed = `${studyId}.${Math.floor(from.getTime() / 1000) + LINK_DAYS * 86_400}`;
  const sig = base64Url(new Uint8Array(await crypto.subtle.sign('HMAC', await linkKey(env.AGENT_APPROVAL_SECRET), new TextEncoder().encode(signed))));
  return `${env.SITE_ORIGIN.replace(/\/+$/, '')}${CASE_STUDY_PATH}${signed}.${sig}`;
}

/** What a token says, or null when it is malformed or forged. */
export async function readCaseStudyToken(secret: string, token: string, now: Date): Promise<{ study_id: string; expired: boolean } | null> {
  const m = TOKEN_RE.exec(token);
  if (!m) return null;
  const sig = Uint8Array.from(atob(m[3].replace(/-/g, '+').replace(/_/g, '/') + '='), (c) => c.charCodeAt(0));
  const valid = await crypto.subtle.verify('HMAC', await linkKey(secret), sig, new TextEncoder().encode(`${m[1]}.${m[2]}`));
  return valid ? { study_id: m[1], expired: Number(m[2]) * 1000 <= now.getTime() } : null;
}
