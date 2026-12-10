// redirect_to allow-list of the auth surface (PHASE7_SPEC.md §4.9.3; recover, the sign-up link, /verify).
//
// A redirect is accepted only as an absolute https: URL without userinfo and without a port whose host is
//   (a) www.micronshub.eu,
//   (b) <slug>.micronshub.eu where <slug> is one DNS label, not a reserved label (§4.1), and the slug of a tenants
//       row with is_active = 1 (one indexed lookup, answer cached per isolate for 60 s; a failed lookup refuses and
//       is not cached), or
//   (c) exactly a host listed in the ops var AUTH_REDIRECT_HOSTS (comma list).
// http://localhost:<port> and http://127.0.0.1:<port> are accepted only under the T2 runtime guard (§5.5: the var
// T2_DATA_ADMIN = '1' and t2SeamsAllowed for the request). On every accepted host the path must be exactly one of
// REDIRECT_PATHS, the app pages that receive a session or an error in the fragment ('/reset-password', the page
// the app sends as redirectTo and the page of the sign-up link, and '/', the fallback); the query may stay. A
// raw value with control characters, white space or a backslash is refused before parsing; the accepted URL is
// returned normalised and without a fragment, so the Location header is exactly the URL that was checked.
// Anything else → null, and callers use `${SITE_ORIGIN}/`.

import { DEFAULT_SITE_ORIGIN, REDIRECT_TENANT_CACHE_MS, RESERVED_SUBDOMAIN_LABELS } from '../../../../shared/src/data/constants';
import { t2SeamsAllowed } from '../../../../shared/src/data/t2-bridge';
import type { SqlDriver } from '../../../../shared/src/data/types';
import type { DataPlaneEnv } from '../env';

const ROOT_DOMAIN = 'micronshub.eu';
const PRIMARY_HOST = `www.${ROOT_DOMAIN}`;
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MAX_REDIRECT_LENGTH = 2048;
// C0 controls, space, DEL and backslash.
const REFUSED_CHARS_RE = /[\u0000- \u007f\\]/;
const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1'];
/** The only paths a redirect may name, compared after URL normalisation (exact, case-sensitive). */
export const REDIRECT_PATHS: readonly string[] = ['/reset-password', '/'];

export interface RedirectContext {
  env: DataPlaneEnv;
  driver: SqlDriver;
  /** URL of the auth request (the T2 guard checks its host). */
  requestUrl: URL;
  nowMs: number;
}

/** `${SITE_ORIGIN}` without a trailing slash. */
export function siteOrigin(env: Pick<DataPlaneEnv, 'SITE_ORIGIN'>): string {
  return (env.SITE_ORIGIN || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');
}

/** The redirect used when none passes the check: `${SITE_ORIGIN}/`. */
export function fallbackRedirect(env: Pick<DataPlaneEnv, 'SITE_ORIGIN'>): string {
  return `${siteOrigin(env)}/`;
}

const tenantCache = new Map<string, { active: boolean; expiresMs: number }>();

/** Empties the tenant-slug cache (tests). */
export function resetRedirectCache(): void {
  tenantCache.clear();
}

function extraHosts(env: DataPlaneEnv): string[] {
  return (env.AUTH_REDIRECT_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
}

function tenantLabel(host: string): string | null {
  const suffix = `.${ROOT_DOMAIN}`;
  if (!host.endsWith(suffix)) return null;
  const label = host.slice(0, -suffix.length);
  if (!LABEL_RE.test(label) || RESERVED_SUBDOMAIN_LABELS.includes(label)) return null;
  return label;
}

async function tenantActive(label: string, c: RedirectContext): Promise<boolean> {
  const cached = tenantCache.get(label);
  if (cached && cached.expiresMs > c.nowMs) return cached.active;
  let active: boolean;
  try {
    const result = await c.driver.all({ sql: 'SELECT 1 AS ok FROM tenants WHERE slug = ? AND is_active = 1 LIMIT 1', params: [label] });
    active = result.rows.length > 0;
  } catch {
    return false;
  }
  if (tenantCache.size >= 1000) tenantCache.clear();
  tenantCache.set(label, { active, expiresMs: c.nowMs + REDIRECT_TENANT_CACHE_MS });
  return active;
}

function loopbackAllowed(url: URL, c: RedirectContext): boolean {
  if (!LOOPBACK_HOSTS.includes(url.hostname) || url.port === '') return false;
  if (c.env.T2_DATA_ADMIN !== '1') return false;
  try {
    return t2SeamsAllowed(c.env, c.requestUrl);
  } catch {
    return false;
  }
}

/** The checked redirect (normalised, no fragment), or null when it is not allowed. */
export async function checkRedirect(raw: unknown, c: RedirectContext): Promise<string | null> {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_REDIRECT_LENGTH || REFUSED_CHARS_RE.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (!REDIRECT_PATHS.includes(url.pathname)) return null;
  url.hash = '';
  if (url.protocol === 'http:') return loopbackAllowed(url, c) ? url.href : null;
  if (url.protocol !== 'https:' || url.port !== '') return null;
  const host = url.hostname;
  if (host === PRIMARY_HOST || extraHosts(c.env).includes(host)) return url.href;
  const label = tenantLabel(host);
  if (label && await tenantActive(label, c)) return url.href;
  return null;
}
