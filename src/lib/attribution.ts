/**
 * The first visit of this browser session (roadmap WP 1.1): landing path, referring host, campaign values and the ad
 * click id. Kept in sessionStorage (gone when the tab closes, never sent anywhere by itself) and sent once, inside
 * the quote request. The server checks and cuts every value again (workers/shared/src/business/attribution.ts).
 *
 * Nothing here may break a page or a request: storage can be blocked, so every access is in try/catch and a copy in
 * memory serves the visit when nothing can be stored.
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

function stored(): FirstVisit | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(FIRST_VISIT_KEY) ?? 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as FirstVisit) : null;
  } catch {
    return null;
  }
}

/** Call once in main.tsx, before the router can change the address. Only the first page of the session counts. */
export function captureFirstVisit(): void {
  try {
    memory = stored() ?? visitOf(window.location.href, document.referrer, new Date());
    sessionStorage.setItem(FIRST_VISIT_KEY, JSON.stringify(memory));
  } catch {
    /* storage blocked: the copy in memory stays */
  }
}

/** For p_payload.attribution; undefined (the key is left out of the request) when nothing was captured. */
export function firstVisit(): FirstVisit | undefined {
  return memory ?? stored() ?? undefined;
}
