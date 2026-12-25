// Switches of the public pages in React (roadmap WP 1.3): the state of quote.*, site.* and portal.* flags (and agent.chat) from
// GET /api/site-flags (microns-site, workers/site/src/site-flags.ts).
//
//   const calculators = useSiteFlag('site.calculators');
//   if (!calculators.on) return null;            // also while loading and after any failure
//   const live = calculators.value.live;         // only fields the flag list names in public_values
//
// Rules
//   - Off until proven on: `on` is false before the answer, after an error, a timeout or an answer that does not have
//     the expected shape. `ready` tells the difference between "not known yet" and "off" (for a page that would
//     otherwise show "not found" too early).
//   - The first paint never waits: nothing is asked before a component that uses a flag is mounted, and a page without
//     such a component sends no request. One request serves every component of the page load.
//   - Only types come from the flag list: its sentences are for staff and stay out of the visitor's bundle.
//   - A switch here only hides or shows. Whatever a flag allows is decided again on the server.
import { useEffect, useSyncExternalStore } from 'react';
import type { SiteFlagKey } from '../../workers/shared/src/flags/registry';

export const SITE_FLAGS_URL = '/api/site-flags';
export const SITE_FLAGS_TIMEOUT_MS = 4000;

type Flags = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

export interface SiteFlag {
  ready: boolean;
  on: boolean;
  value: Readonly<Record<string, unknown>>;
}

interface Store {
  ready: boolean;
  flags: Flags;
}

const EMPTY = Object.freeze({});
const START: Store = Object.freeze({ ready: false, flags: EMPTY });

let store: Store = START;
let request: Promise<void> | null = null;
const listeners = new Set<() => void>();

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** The flags of an answer, or null when it does not have the expected shape. */
export function parseSiteFlags(body: unknown): Flags | null {
  if (!isRecord(body) || body.v !== 1 || !isRecord(body.flags)) return null;
  return Object.values(body.flags).every(isRecord) ? (body.flags as Flags) : null;
}

function set(next: Store): void {
  store = next;
  for (const listener of listeners) listener();
}

/** Asks once per page load; after a failure the next component that mounts asks again. Never throws. */
export function loadSiteFlags(): Promise<void> {
  request ??= (async () => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), SITE_FLAGS_TIMEOUT_MS);
    let flags: Flags | null = null;
    try {
      const res = await fetch(SITE_FLAGS_URL, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: abort.signal });
      if (res.ok) flags = parseSiteFlags(await res.json());
    } catch {
      flags = null;
    } finally {
      clearTimeout(timer);
    }
    if (!flags) request = null;
    set({ ready: true, flags: flags ?? EMPTY });
  })();
  return request;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** State of one flag (rules in the header). ask false: nothing is asked yet. */
export function useSiteFlag(key: SiteFlagKey, ask = true): SiteFlag {
  const state = useSyncExternalStore(subscribe, () => store, () => START);
  useEffect(() => {
    if (ask) void loadSiteFlags();
  }, [ask]);
  const on = Object.prototype.hasOwnProperty.call(state.flags, key);
  return { ready: state.ready, on, value: on ? state.flags[key] : EMPTY };
}

/** Tests only: forget the answer. */
export function resetSiteFlags(): void {
  request = null;
  store = START;
}
