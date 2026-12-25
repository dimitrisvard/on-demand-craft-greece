// The four answer links of the closing question (roadmap WP 2.3): signed, no login, valid until
// REASON_LINK_DAYS after the quote was sent.
//
//   token   '<quote workflow id>.<reason letter>.<expiry, unix seconds>.<sig>'
//   sig     base64url(HMAC-SHA256(K, '<first three parts>')), K = HKDF-SHA256 of AGENT_APPROVAL_SECRET (empty salt, info
//           LINK_INFO), so a signature made for another purpose never fits here
// The token names nobody. Single use is not a matter of the token but of the table: one row per quote with source 'link'
// (store.ts), whichever of the four links is used first.

import { LINK_REASONS, REASON_PATH, type LinkReason } from '../../../shared/src/business/quote-outcomes';
import { need } from '../agents/config';
import type { OpsEnv } from '../env';
import { base64Url } from '../ports/p5';

export const LINK_INFO = 'microns-quote-reason-v1';
export const REASON_LINK_DAYS = 120;

const LETTER: Readonly<Record<LinkReason, string>> = { price: 'p', delivery_time: 'd', went_elsewhere: 'e', project_stopped: 's' };
const TOKEN_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([pdes])\.(\d{10})\.([A-Za-z0-9_-]{43})$/;

async function linkKey(secret: string): Promise<CryptoKey> {
  const text = new TextEncoder();
  const ikm = await crypto.subtle.importKey('raw', text.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: text.encode(LINK_INFO) }, ikm, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
}

/** One link per reason, in the order of LINK_REASONS. The same quote and start always give the same links. */
export async function reasonLinks(env: OpsEnv, quoteWorkflowId: string, quoteSentAt: Date): Promise<Array<{ reason: LinkReason; url: string }>> {
  need(env, 'AGENT_APPROVAL_SECRET');
  const key = await linkKey(env.AGENT_APPROVAL_SECRET);
  const exp = Math.floor(quoteSentAt.getTime() / 1000) + REASON_LINK_DAYS * 86_400;
  const origin = env.SITE_ORIGIN.replace(/\/+$/, '');
  return Promise.all(LINK_REASONS.map(async (reason) => {
    const signed = `${quoteWorkflowId}.${LETTER[reason]}.${exp}`;
    const sig = base64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed))));
    return { reason, url: `${origin}${REASON_PATH}${signed}.${sig}` };
  }));
}

/** What a token says, or null when it is malformed, forged or expired. */
export async function readReasonToken(secret: string, token: string, now: Date): Promise<{ quote_workflow_id: string; reason: LinkReason } | null> {
  const m = TOKEN_RE.exec(token);
  if (!m || Number(m[3]) * 1000 <= now.getTime()) return null;
  const reason = LINK_REASONS.find((r) => LETTER[r] === m[2]);
  const sig = Uint8Array.from(atob(m[4].replace(/-/g, '+').replace(/_/g, '/') + '='), (c) => c.charCodeAt(0));
  const valid = await crypto.subtle.verify('HMAC', await linkKey(secret), sig, new TextEncoder().encode(`${m[1]}.${m[2]}.${m[3]}`));
  return valid && reason ? { quote_workflow_id: m[1], reason } : null;
}
