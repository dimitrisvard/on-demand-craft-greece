/**
 * The first visit of this browser session (roadmap WP 1.1): landing path, referring host, campaign values and the ad
 * click id, sent once, inside the quote request. The server checks and cuts every value again
 * (workers/shared/src/business/attribution.ts).
 *
 * Cookie choice (CookieConsentBanner, 'cookie_consent_choice'): the values live in memory. Only after "Accept" are they
 * also kept in sessionStorage (gone when the tab closes; listed in the cookie policy, middleware/labels/legalLabels.ts),
 * and only then does a request carry the campaign values and the click id. Without it a request tells the first page
 * and the referring site, and a full page load starts the visit again. The choice is read again at submit time.
 *
 * Nothing here may break a page or a request: storage can be blocked, so every access is in try/catch.
 */
export interface FirstVisit {
  landing_path: string;
  referrer_host?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  gclid?: string;
  first_seen_at: string;
}

export const FIRST_VISIT_KEY = 'mh_first_visit';
const CONSENT_KEY = 'cookie_consent_choice';
const QUERY_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'gclid'] as const;

let memory: FirstVisit | null = null;

/** The visit as a URL and a referrer describe it: path without query, host only. */
export function visitOf(href: string, referrer: string, now: Date): FirstVisit {
  const url = new URL(href);
  const visit: FirstVisit = { landing_path: url.pathname.slice(0, 200), first_seen_at: now.toISOString() };
  try {
    const host = referrer ? new URL(referrer).hostname : '';
    if (host && host !== url.hostname) visit.referrer_host = host;
  } catch {
    /* not a URL */
  }
  for (const key of QUERY_KEYS) {
    const value = url.searchParams.get(key);
    // A cut click id is worthless, so gclid is sent whole or not at all.
    if (value) {
      if (key !== 'gclid') visit[key] = value.slice(0, 80);
      else if (value.length <= 512) visit[key] = value;
    }
  }
  return visit;
}

function accepted(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === 'accepted';
  } catch {
    return false;
  }
}

function stored(): FirstVisit | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(FIRST_VISIT_KEY) ?? 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as FirstVisit) : null;
  } catch {
    return null;
  }
}

/** Stores or removes the visit as the current choice says; the banner calls it after each click. */
export function applyVisitConsent(): void {
  try {
    if (!accepted()) sessionStorage.removeItem(FIRST_VISIT_KEY);
    else if (memory) sessionStorage.setItem(FIRST_VISIT_KEY, JSON.stringify(memory));
  } catch {
    /* storage blocked: the copy in memory stays */
  }
}

/** Call once in main.tsx, before the router can change the address. Only the first page of the session counts. */
export function captureFirstVisit(): void {
  try {
    memory = (accepted() ? stored() : null) ?? visitOf(window.location.href, document.referrer, new Date());
  } catch {
    /* an address that cannot be read: no source */
  }
  applyVisitConsent();
}

/** For p_payload.attribution; undefined (the key is left out of the request) when nothing was captured. */
export function firstVisit(): FirstVisit | undefined {
  if (!memory) return undefined;
  if (accepted()) return memory;
  const { landing_path, referrer_host, first_seen_at } = memory;
  return { landing_path, ...(referrer_host ? { referrer_host } : {}), first_seen_at };
}
