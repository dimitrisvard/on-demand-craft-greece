// Where the browser sends its data, auth, storage and function calls (PHASE7_SPEC.md §4.15, D7-4, F7-7, F7-32).
//
// Rules:
// - With the build variable VITE_DATA_SAME_ORIGIN = '1', a page served over https on micronshub.eu, on a
//   one-label subdomain of it (www, tenant hosts) or on a host listed in VITE_DATA_PREVIEW_HOSTS talks to its own
//   origin (/rest/v1, /auth/v1, /storage/v1, /functions/v1 of the same site).
// - Everywhere else (the Vercel build, which never sets the variable; local dev; the build-time prerender on
//   http://localhost) the base URL is VITE_SUPABASE_URL exactly as given, as before.
// - Nothing runs at import: dataBaseUrl() reads the build env and window.location on every call, so a page that
//   builds a function URL gets the origin it is served from.
// - The anon key is a public constant on the same-origin data plane; it is not a credential.

/** Public anon key of the same-origin data plane (the server-side constant has the same value). */
export const PUBLIC_ANON_KEY = 'microns-public-anon-key';

/** The build variables read here (each read on its own from import.meta.env, see buildEnv). */
export interface DataEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_DATA_SAME_ORIGIN?: string;
  VITE_DATA_PREVIEW_HOSTS?: string;
}

/** The parts of window.location read here. */
export interface Loc {
  protocol: string;
  hostname: string;
  origin: string;
}

const MISSING_ENV = 'Missing Supabase environment variables. Please check your .env file.';

const APEX = 'micronshub.eu';
// One DNS label (letters, digits, inner dashes) in front of the apex: www and the tenant hosts.
const ONE_LABEL_SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.micronshub\.eu$/;

function normaliseHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.$/, '');
}

/**
 * The hostname of one VITE_DATA_PREVIEW_HOSTS entry. An entry may be written as a bare host or as a URL
 * (`https://host`, `host:443`, `https://host/path`): only its hostname counts. An entry that does not parse
 * gives '' and is dropped.
 */
function hostOfEntry(entry: string): string {
  const text = entry.trim();
  if (!text) return '';
  try {
    return normaliseHost(new URL(text.includes('://') ? text : `https://${text}`).hostname);
  } catch {
    return '';
  }
}

/** Hosts of the comma list VITE_DATA_PREVIEW_HOSTS (hostname of each entry, lower case, empty or unparsable entries dropped). */
export function previewHostsOf(list: string | undefined): string[] {
  return (list ?? '')
    .split(',')
    .map(hostOfEntry)
    .filter((host) => host.length > 0);
}

/** True for micronshub.eu, a one-label subdomain of it, and an exact listed preview host. */
export function isDataHost(hostname: string, previewHosts: readonly string[]): boolean {
  const host = normaliseHost(hostname);
  if (!host) return false;
  if (host === APEX || ONE_LABEL_SUBDOMAIN.test(host)) return true;
  return previewHosts.some((preview) => hostOfEntry(preview) === host);
}

/** True when this page talks to its own origin: the flag is on, the page is https and its host is a data host. */
export function usesSameOrigin(env: DataEnv, loc: Loc | undefined): boolean {
  if (env.VITE_DATA_SAME_ORIGIN !== '1' || !loc) return false;
  if (loc.protocol !== 'https:') return false;
  return isDataHost(loc.hostname, previewHostsOf(env.VITE_DATA_PREVIEW_HOSTS));
}

/** The page's origin under usesSameOrigin(), else VITE_SUPABASE_URL as given; throws when neither is available. */
export function resolveDataUrl(env: DataEnv, loc: Loc | undefined): string {
  if (loc && usesSameOrigin(env, loc)) return loc.origin;
  const url = env.VITE_SUPABASE_URL;
  if (!url) throw new Error(MISSING_ENV);
  return url;
}

/** Same origin: VITE_SUPABASE_ANON_KEY or the public constant; otherwise VITE_SUPABASE_ANON_KEY (required). */
export function resolveAnonKey(env: DataEnv, sameOrigin: boolean): string {
  const key = env.VITE_SUPABASE_ANON_KEY;
  if (sameOrigin) return key || PUBLIC_ANON_KEY;
  if (!key) throw new Error(MISSING_ENV);
  return key;
}

function currentLoc(): Loc | undefined {
  return typeof window === 'undefined' ? undefined : window.location;
}

// Each variable is read with its own static property access, never through the bare `import.meta.env` object:
// a Vite build replaces `import.meta.env.<NAME>` by that one value, but inlines the whole build env (every VITE_*
// variable, the ones vite.config.ts keeps out of the client included) wherever the bare object is used.
// tests/frontend-api/function-urls.test.ts asserts that no file under src/ uses the bare object.
function buildEnv(): DataEnv {
  return {
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
    VITE_DATA_SAME_ORIGIN: import.meta.env.VITE_DATA_SAME_ORIGIN,
    VITE_DATA_PREVIEW_HOSTS: import.meta.env.VITE_DATA_PREVIEW_HOSTS,
  };
}

let warnedNotDataHost = false;

/**
 * In a same-origin build, an https page whose host is not a data host (for example a preview host missing from
 * VITE_DATA_PREVIEW_HOSTS) still sends its calls to VITE_SUPABASE_URL; say so once per page load. Builds without
 * the flag (Vercel, local dev) never warn.
 */
function warnOnceIfNotDataHost(env: DataEnv, loc: Loc | undefined): void {
  if (warnedNotDataHost || env.VITE_DATA_SAME_ORIGIN !== '1' || !loc || loc.protocol !== 'https:') return;
  if (usesSameOrigin(env, loc)) return;
  warnedNotDataHost = true;
  console.warn(
    `[data-url] ${loc.hostname} is not a data host of this build (micronshub.eu, a one-label subdomain of it or a host in VITE_DATA_PREVIEW_HOSTS); data calls go to VITE_SUPABASE_URL.`,
  );
}

/** Base URL for every data-plane call of the browser, evaluated per call (F7-32). */
export function dataBaseUrl(): string {
  const env = buildEnv();
  const loc = currentLoc();
  warnOnceIfNotDataHost(env, loc);
  return resolveDataUrl(env, loc);
}

/** Anon key for the client, matching the base URL dataBaseUrl() returns right now. */
export function dataAnonKey(): string {
  return resolveAnonKey(buildEnv(), usesSameOrigin(buildEnv(), currentLoc()));
}
