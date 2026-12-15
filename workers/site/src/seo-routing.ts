// Canonical addresses, 301s and app-route robots (SEO work order 2026-12-15, Phase 3.1 and 3.3). Router step 1b,
// right after the redirect table of src/redirects.ts.
//
//   canonicalTarget(pathname)   the one address a request should land on, or null when it is already canonical.
//                               Rules are applied until none matches, so every case is one 301:
//     /                                   -> /en (x-default is English)
//     /EN, /De/...                        -> lower-case language segment
//     /en/, /en/services/cnc-machining/   -> no trailing slash (language paths and language-less main paths)
//     /{lang}/home                        -> /{lang}
//     /fi/blog[/...]                      -> /fi/blogi[/...];  /sv|nb/blog[/...] -> /sv|nb/blogg[/...]
//     the dead service addresses old articles used (SERVICE_ALIASES)
//     the Finnish duplicate article        -> the version the other languages' hreflang points to
//     /quote-request                       -> /en/quote; other language-less main paths -> /en/<path>
//   isAppPath(pathname)          app routes (login, dashboards): served as the SPA with X-Robots-Tag: noindex
//   isLanguageLessUnknown(path)  a path outside the languages, the app and the data plane: a 404 when strict
//
// The query string is kept by the caller. Locations are percent-encoded (the Finnish slugs hold ö).

import { LANGUAGES } from '../../../middleware/types';

const LANGS: ReadonlySet<string> = new Set(LANGUAGES);

/** Dead service addresses used by old article links -> the live page (encoded). */
export const SERVICE_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  '/fi/palvelut/cnc-tyosto': '/fi/palvelut/cnc-ty%C3%B6st%C3%B6',
  '/da/tjenester/sproejtestoebning': '/da/tjenester/sprojtestobning',
  '/nb/tjenester/sproyetestoping': '/nb/tjenester/sproytestoping',
  '/sv/tjanster/sprutgjutning': '/sv/tjanster/formsprutning',
  '/sv/tjanster/platarbe': '/sv/tjanster/platbearbetning',
  '/en/injection-molding': '/en/services/injection-molding',
  // Two translations of one English article with the same title (Phase 3.1 item 10): the kept one is the one the
  // other languages' hreflang names; the other row is unpublished by migration 0016.
  '/fi/blogi/tinapinnoite-vs-hopeapinnoite-juotettavuus-sahkoisissa-liittimissa': '/fi/blogi/tinapinnoite-vs-hopeapinnoite-juotettavuus-sahkolittimille',
});

/** Language-less main paths of the SPA and old links -> the English page. */
const MAIN_PATHS: ReadonlySet<string> = new Set([
  'about', 'contact', 'contact/success', 'cookie-policy', 'education', 'industries', 'legal-notice', 'our-work',
  'privacy-policy', 'quote', 'quote/success', 'services', 'services/cnc-machining', 'services/sheet-metal',
  'services/3d-printing', 'services/injection-molding', 'services/surface-finishes', 'services/rapid-prototyping',
  'blog', 'materials', 'terms',
]);
const MAIN_ALIASES: Readonly<Record<string, string>> = Object.freeze({ 'quote-request': 'quote', impressum: 'legal-notice' });

function mainTarget(rest: string): string | null {
  if (MAIN_PATHS.has(rest)) return `/en/${rest}`;
  if (Object.prototype.hasOwnProperty.call(MAIN_ALIASES, rest)) return `/en/${MAIN_ALIASES[rest]}`;
  // /blog/<slug>, /blog/category/<c>, /materials/<slug>: the English address (a 404 there if it does not exist).
  if (/^(blog|materials)\/[a-z0-9][a-z0-9/-]*$/.test(rest)) return `/en/${rest}`;
  return null;
}

function isLanguagePath(pathname: string): boolean {
  const seg = pathname.split('/')[1] ?? '';
  return LANGS.has(seg);
}

/** One rule step, or null. */
function step(p: string): string | null {
  if (p === '/') return '/en';
  // Upper- or mixed-case language segment.
  const m = /^\/([A-Za-z]{2})(\/.*)?$/.exec(p);
  if (m && m[1] !== m[1].toLowerCase() && LANGS.has(m[1].toLowerCase())) return `/${m[1].toLowerCase()}${m[2] ?? ''}`;
  // Trailing slash on a language path or a language-less main path.
  if (p.length > 1 && p.endsWith('/')) {
    const bare = p.replace(/\/+$/, '') || '/';
    if (bare === '/' || isLanguagePath(bare) || mainTarget(bare.slice(1)) !== null) return bare;
  }
  const home = /^\/([a-z]{2})\/home$/.exec(p);
  if (home && LANGS.has(home[1])) return `/${home[1]}`;
  const blog = /^\/(fi|sv|nb)\/blog(\/.*)?$/.exec(p);
  if (blog) return `/${blog[1]}/${blog[1] === 'fi' ? 'blogi' : 'blogg'}${blog[2] ?? ''}`;
  if (Object.prototype.hasOwnProperty.call(SERVICE_ALIASES, p)) return SERVICE_ALIASES[p];
  if (!isLanguagePath(p)) {
    const main = mainTarget(p.slice(1));
    if (main) return main;
  }
  return null;
}

function decoded(pathname: string): string {
  try {
    return decodeURIComponent(pathname).normalize('NFC');
  } catch {
    return pathname;
  }
}

/** The canonical path for a request path, or null when it already is canonical. */
export function canonicalTarget(pathname: string): string | null {
  let p = pathname;
  let changed = false;
  for (let i = 0; i < 6; i++) {
    const next = step(p) ?? (p !== decoded(p) ? step(decoded(p)) : null);
    if (next === null || next === p) break;
    p = next;
    changed = true;
  }
  return changed ? p : null;
}

export function canonicalRedirect(url: URL): Response | null {
  const target = canonicalTarget(url.pathname);
  if (!target) return null;
  return new Response(null, { status: 301, headers: { Location: target + url.search } });
}

const APP_PREFIXES = ['/dashboard', '/customer', '/partner'];
const APP_EXACT: ReadonlySet<string> = new Set(['/login', '/reset-password']);

export function isAppPath(pathname: string): boolean {
  if (APP_EXACT.has(pathname)) return true;
  if (APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
  const m = /^\/([a-z]{2})\/login$/.exec(pathname);
  return m !== null && LANGS.has(m[1]);
}

/** A language-less path that no part of the site serves (static files are checked by the caller). */
export function isLanguageLessUnknown(pathname: string): boolean {
  if (isLanguagePath(pathname) || isAppPath(pathname)) return false;
  if (pathname === '/' || pathname.startsWith('/api/') || pathname.startsWith('/__')) return false;
  return true;
}
