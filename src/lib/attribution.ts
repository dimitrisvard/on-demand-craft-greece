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
 * The campaign of an ad click (click id, utm values) is only in the address of the first page. A visitor may accept later,
 * on another page, and the Google tag reads the click id from the address (src/lib/googleTag.ts). So the campaign is kept
 * in memory and put back into the address right before the tag is loaded (putCampaignBack). For a link that loads a whole
 * new page it is put into the address at the click, so that the new page finds it in its referrer (watchLinks). Nothing of
 * this is stored on the visitor's device.
 *
 * Nothing here may break a page or a request: storage can be blocked, so every access is in try/catch.
 */
import { cookieChoice } from './cookieConsent';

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

/** What the Google tag reads from an address: click ids and campaign values. */
const CAMPAIGN_KEYS = ['gclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id'];

let memory: FirstVisit | null = null;
let campaign: Array<[key: string, value: string]> = [];

/** Campaign values of the page's own address; without any, those of the page of this site the visitor came from. */
export function campaignOf(href: string, referrer: string): Array<[string, string]> {
  const of = (address: URL) => CAMPAIGN_KEYS.flatMap((key): Array<[string, string]> => {
    const value = address.searchParams.get(key);
    return value && value.length <= 512 ? [[key, value]] : [];
  });
  const here = new URL(href);
  const own = of(here);
  if (own.length > 0 || !referrer) return own;
  const before = new URL(referrer);
  return before.origin === here.origin ? of(before) : [];
}

/** Writes the campaign of this visit into the address of the page that is open. The router and its history entry stay as they are. */
export function putCampaignBack(): void {
  if (campaign.length === 0) return;
  try {
    const url = new URL(window.location.href);
    for (const [key, value] of campaign) url.searchParams.set(key, value);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url.href);
  } catch {
    /* the address stays as it is: the click is then not measured */
  }
}

/** Before a link of this site loads a whole new page and the visitor has not chosen yet: hand the campaign on in the referrer. */
function watchLinks(): void {
  document.addEventListener('click', (event) => {
    // The router has already taken the links it handles itself.
    if (event.defaultPrevented || cookieChoice() !== null) return;
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (link && link.origin === window.location.origin && link.pathname + link.search !== window.location.pathname + window.location.search) putCampaignBack();
  });
}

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

const accepted = (): boolean => cookieChoice() === 'accepted';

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
    const undecided = cookieChoice() === null;
    campaign = campaignOf(window.location.href, undecided ? document.referrer : '');
    if (undecided && campaign.length > 0) watchLinks();
    const visit = visitOf(window.location.href, document.referrer, new Date());
    // An ad click whose first page was left by a link that loaded this one.
    for (const [key, value] of campaign) {
      const known = QUERY_KEYS.find((k) => k === key);
      if (known && !visit[known]) visit[known] = known === 'gclid' ? value : value.slice(0, 80);
    }
    memory = (accepted() ? stored() : null) ?? visit;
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
