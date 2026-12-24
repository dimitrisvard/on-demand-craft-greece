// Address of the partner cost page: https://<site>/partner/cost/<token> (roadmap WP 4.1).
//
//   request   <id of the partner_cost_requests row, 32 hex>-<signature>
//   sample    sample-<signature>: the same page with invented data, for the owner to show around
//
// signature = base64url(HMAC-SHA256(K, 'request|<id>' or 'sample')), K derived by HKDF-SHA256 from AGENT_APPROVAL_SECRET
// (empty salt, info PARTNER_LINK_INFO), so it can never be used as an approval token or a file link and the address is
// written down nowhere. Whether a request is still open (7 days, not withdrawn) is decided by its row.

import type { OpsEnv } from '../env';
import { need } from '../agents/config';

export const PARTNER_LINK_INFO = 'microns-partner-cost-v1';
export const PARTNER_COST_PATH = '/partner/cost/';

export type PartnerLink = { kind: 'request'; id: string } | { kind: 'sample' };

async function linkKey(secret: string): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(PARTNER_LINK_INFO) },
    ikm,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  );
}

const signedText = (link: PartnerLink) => new TextEncoder().encode(link.kind === 'sample' ? 'sample' : `request|${link.id}`);

export async function partnerToken(secret: string, link: PartnerLink): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await linkKey(secret), signedText(link)));
  const sig = btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${link.kind === 'sample' ? 'sample' : link.id.replace(/-/g, '')}-${sig}`;
}

/** What a token stands for, or null when its shape or signature is wrong. */
export async function readPartnerToken(secret: string, token: string): Promise<PartnerLink | null> {
  const m = /^(sample|[0-9a-f]{32})-([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return null;
  const link: PartnerLink = m[1] === 'sample' ? { kind: 'sample' } : { kind: 'request', id: m[1].replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') };
  const mac = Uint8Array.from(atob(`${m[2].replace(/-/g, '+').replace(/_/g, '/')}=`), (c) => c.charCodeAt(0));
  return (await crypto.subtle.verify('HMAC', await linkKey(secret), mac, signedText(link))) ? link : null;
}

export async function partnerUrl(env: OpsEnv, link: PartnerLink): Promise<string> {
  need(env, 'AGENT_APPROVAL_SECRET');
  return `${env.SITE_ORIGIN.replace(/\/+$/, '')}${PARTNER_COST_PATH}${await partnerToken(env.AGENT_APPROVAL_SECRET, link)}`;
}
