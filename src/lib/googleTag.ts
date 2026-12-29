/**
 * The only place that talks to Google (Analytics 4 and Google Ads, one tag). Rule of the owner's cookie banner: before
 * "Accept" the page asks Google for nothing and sends it nothing, not even a signal without cookies.
 *
 *   - "Accept", now or on an earlier visit: the consent state first, then the tag, once per page load. The tag itself sends the
 *     page view, and one more for every change of the address inside the app (GA4 "enhanced measurement", history events), so
 *     nothing here sends page views: a second one would count double.
 *   - No choice yet: events wait in the memory of this page. "Accept" sends them, a page load or "Decline" drops them.
 *   - "Decline", also from an earlier visit: no tag, no events, and the Google cookies and entries of earlier visits are
 *     deleted. A tag that is already running cannot be taken off a page and Google Ads would still send signals without
 *     cookies, so it gets no more commands (silence) and the page is loaded again without it.
 *   - Staff and partner pages, whatever the choice: no tag, no events. Google's tag reads e-mail addresses off a page and sends
 *     them as a hash, and the addresses of these pages hold names of customers and of their files. Coming from a public page
 *     with the tag running, the page is loaded again without it. The customer portal is measured: its quote form counts requests.
 *
 * index.html holds no Google code; the Worker's pages neither.
 */
import { cookieChoice } from './cookieConsent';
import { putCampaignBack } from './attribution';

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

/** Not a secret: both ids are in every page that Google measures. */
export const GA_MEASUREMENT_ID = 'G-G6T5PMFLRH';
export const GOOGLE_ADS_ID = 'AW-17760727501';
const SCRIPT_URL = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`;
/** Google's own switch: while it is true Analytics of this page neither sends nor stores anything. Google Ads has none. */
const GA_OFF = `ga-disable-${GA_MEASUREMENT_ID}`;
/** The tag costs about 0.8 s of CPU on a phone, so it waits until the page is loaded, or the first touch. */
const DELAY_MS = 1500;
const FIRST_TOUCH = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
const HELD_MAX = 50;

/** Pages that Google never sees: dashboard, partner pages, the sign-in that leads back to one, and the page of a new password. */
const isPrivatePage = (): boolean =>
  /^\/(dashboard|partner|reset-password)(\/|$)/.test(window.location.pathname) || new URLSearchParams(window.location.search).has('returnTo');

type Params = Record<string, unknown>;

let prepared = false;
/** The script was asked for on this page. */
let loaded = false;
/** It has arrived and read the address. */
let running = false;
/** It was not loaded because of a private page; the next public page loads it. */
let refused = false;
let held: Array<[name: string, params: Params | undefined]> = [];

/** The queue's own `push` while the tag is silenced. */
let queuePush: unknown[]['push'] | null = null;

const signals = (value: 'granted' | 'denied') => ({ analytics_storage: value, ad_storage: value, ad_user_data: value, ad_personalization: value });
const setGaOff = (off: boolean) => { (window as unknown as Record<string, boolean>)[GA_OFF] = off; };

/**
 * Stops a tag that is on the page. All it does begins with an entry in window.dataLayer, also what it notices itself (a change
 * of page, a form that is filled in); without entries it sends nothing (tried with Google's script on 29 Dec 2026).
 */
function silence(): void {
  // The script is still on its way: it finds no commands at all, and "Accept" makes a new queue (prepare).
  if (loaded && !running) {
    window.dataLayer = undefined;
    prepared = false;
    return;
  }
  const queue = window.dataLayer;
  if (!queue || queuePush) return;
  setGaOff(true);
  window.gtag?.('consent', 'update', signals('denied'));
  queuePush = queue.push;
  queue.push = () => queue.length;
}

/** "Accept" after "Decline" on the same page. */
function speakAgain(): void {
  if (!window.dataLayer || !queuePush) return;
  window.dataLayer.push = queuePush;
  queuePush = null;
  setGaOff(false);
  window.gtag?.('consent', 'update', signals('granted'));
}

/** The command queue of the tag, consent first. Sends nothing by itself. */
function prepare(): void {
  if (prepared) return;
  prepared = true;
  const queue: unknown[] = (window.dataLayer = window.dataLayer ?? []);
  // The tag reads the arguments object, not an array.
  // eslint-disable-next-line prefer-rest-params
  window.gtag = function gtag() { queue.push(arguments); };
  window.gtag('consent', 'default', signals('granted'));
  window.gtag('js', new Date());
  // Otherwise the tag reads the e-mail address a visitor types into a form and sends it to Google Ads as a hash. The banner and
  // the cookie policy say nothing of that.
  window.gtag('set', 'user_data', null);
  window.gtag('config', GOOGLE_ADS_ID);
  window.gtag('config', GA_MEASUREMENT_ID, { anonymize_ip: false });
}

function load(): void {
  if (cookieChoice() !== 'accepted') return;
  refused = isPrivatePage();
  if (refused) return;
  prepare();
  if (loaded) return;
  loaded = true;
  // The click id of an ad is in the address of the first page only; the tag reads it from the address.
  putCampaignBack();
  const script = document.createElement('script');
  script.async = true;
  script.src = SCRIPT_URL;
  script.onload = () => { running = true; };
  document.head.appendChild(script);
}

function loadWhenIdle(): void {
  const later = () => window.setTimeout(load, DELAY_MS);
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
  for (const type of FIRST_TOUCH) window.addEventListener(type, load, { once: true, passive: true });
}

/** Deletes _ga, _ga_<id>, _gid, _gat*, _gac_* and _gcl_* on this host and every domain above it, and Google's entries in the storage. */
export function removeGoogleTraces(): void {
  const labels = window.location.hostname.split('.');
  const domains = ['', ...labels.map((_, i) => `; domain=${labels.slice(i).join('.')}`)];
  for (const name of document.cookie.split(';').map((c) => c.split('=')[0].trim())) {
    if (!/^(_ga($|_)|_gid$|_gat|_gac_|_gcl_)/.test(name)) continue;
    for (const domain of domains) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
  }
  for (const storage of ['localStorage', 'sessionStorage'] as const) {
    try {
      const area = window[storage];
      for (const key of Object.keys(area)) if (key.startsWith('_gcl_')) area.removeItem(key);
    } catch {
      /* storage blocked: nothing is there */
    }
  }
}

/** Once per page load, before the first render (main.tsx). */
export function startGoogleTag(): void {
  if (cookieChoice() === 'accepted') loadWhenIdle();
  else removeGoogleTraces();
}

/**
 * An event for Google. `send_to` in the parameters names one account; without it the event goes to both. It never throws: a
 * fault in Google's script, or in what a browser extension made of it, must not turn a stored file into a failed one.
 */
export function googleEvent(name: string, params?: Params): void {
  const choice = cookieChoice();
  if (choice === 'declined' || isPrivatePage()) return;
  if (choice === null) {
    if (held.length < HELD_MAX) held.push([name, params]);
    return;
  }
  try {
    prepare();
    window.gtag?.('event', name, params);
  } catch {
    /* not measured */
  }
}

/** After a click in the banner, once the choice is stored. */
export function applyGoogleConsent(reload: () => void = () => window.location.reload()): void {
  const choice = cookieChoice();
  const waiting = held;
  if (choice !== null) held = [];
  if (choice === 'accepted') {
    speakAgain();
    load();
    for (const [name, params] of waiting) googleEvent(name, params);
    return;
  }
  silence();
  removeGoogleTraces();
  if (loaded) reload();
}

/**
 * The choice was changed elsewhere (watchCookieChoice). Accepted there: load the tag here as well. Declined there: this page
 * sends no more events, and it is loaded again at the next change of page (pageChanged), not at once, because the visitor may
 * be in the middle of a request with files.
 */
export function applyChangedConsent(): void {
  applyGoogleConsent(() => undefined);
}

/** After every change of page inside the app (src/hooks/usePageTracking.ts). */
export function pageChanged(reload: () => void = () => window.location.reload()): void {
  if (!loaded) {
    if (refused) load();
    return;
  }
  if (cookieChoice() !== 'accepted' || isPrivatePage()) {
    silence();
    reload();
  } else if (!running) putCampaignBack();
}
