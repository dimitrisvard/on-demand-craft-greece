// Calculators in React (roadmap WP 7.6): which are live (GET /api/tools of microns-site, workers/site/src/tools.ts), the
// texts of one language (a lazy chunk per language) and the hand-over of entered values to the quote form.
//
// Rules
//   - Off until proven on: `live` is empty before the answer and after any failure; `ready` tells "not known yet" from
//     "not live". One request per page load, only when a component that uses it is mounted.
//   - Menus never ask: the Worker puts <meta name="mh-tools"> into the page while a tool is live (toolsInMenu).
//   - Entered values travel in the address of the quote page (?calc=<id>&<field>=<value>): numbers and list ids only,
//     checked again with the registry before they reach the form. The registry (tables, formulas) is loaded by the pages
//     and the hand-over only, never by the header.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AreaRate } from '../../middleware/tools/compute/laserCost';
import { isToolId, type ToolId } from '../../middleware/tools/slugs';
import type { ToolsText } from '../../middleware/tools/types';

export const TOOLS_URL = '/api/tools';
const TIMEOUT_MS = 4000;

export interface ToolsState {
  ready: boolean;
  live: readonly ToolId[];
  rates: readonly AreaRate[];
}

const START: ToolsState = Object.freeze({ ready: false, live: [], rates: [] });
let store: ToolsState = START;
let request: Promise<ToolsState> | null = null;
const listeners = new Set<() => void>();

/** The state of an answer, or null when it does not have the expected shape. */
export function parseTools(body: unknown): ToolsState | null {
  const b = body as { v?: unknown; live?: unknown; rates?: unknown } | null;
  if (typeof b !== 'object' || b === null || b.v !== 1 || !Array.isArray(b.live) || !Array.isArray(b.rates)) return null;
  return { ready: true, live: b.live.filter(isToolId), rates: b.rates as AreaRate[] };
}

/** Asks once per page load; after a failure the next component that mounts asks again. Never throws. */
export function loadTools(): Promise<ToolsState> {
  request ??= (async () => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    let next: ToolsState | null = null;
    try {
      const res = await fetch(TOOLS_URL, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: abort.signal });
      if (res.ok) next = parseTools(await res.json());
    } catch {
      next = null;
    } finally {
      clearTimeout(timer);
    }
    if (!next) request = null;
    store = next ?? { ready: true, live: [], rates: [] };
    for (const listener of listeners) listener();
    return store;
  })();
  return request;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTools(): ToolsState {
  const state = useSyncExternalStore(subscribe, () => store, () => START);
  useEffect(() => { void loadTools(); }, []);
  return state;
}

/** Tests only: forget the answer. */
export function resetTools(): void {
  request = null;
  store = START;
}

/** True when the page came with the sign that at least one calculator is live. */
export function toolsInMenu(): boolean {
  return typeof document !== 'undefined' && !!document.querySelector('meta[name="mh-tools"]')?.getAttribute('content');
}

// ---- texts ----

const loaders = import.meta.glob<{ default: unknown }>('../../middleware/tools/i18n/*.json');
const texts = new Map<string, ToolsText>();
const fileOf = (lang: string): string => `../../middleware/tools/i18n/${lang}.json`;

export async function loadToolsText(lang: string): Promise<ToolsText> {
  const use = loaders[fileOf(lang)] ? lang : 'en';
  const hit = texts.get(use);
  if (hit) return hit;
  const text = (await loaders[fileOf(use)]()).default as ToolsText;
  texts.set(use, text);
  return text;
}

/** null while the language file loads. */
export function useToolsText(lang: string): ToolsText | null {
  const [text, setText] = useState<ToolsText | null>(() => texts.get(lang) ?? null);
  useEffect(() => {
    let live = true;
    setText(texts.get(lang) ?? null);
    loadToolsText(lang).then((loaded) => { if (live) setText(loaded); }, () => { /* the next visit asks again */ });
    return () => { live = false; };
  }, [lang]);
  return text;
}
