// Calculators in React (roadmap WP 7.6): which are live (GET /api/tools of microns-site, workers/site/src/tools.ts), the
// texts of one language (a lazy chunk per language) and the hand-over of entered values to the quote form.
//
// Rules
//   - The page itself says what is live (meta mh-tools, and mh-tool-rates on a calculator page; the Worker's toolsHead), so
//     a calculator page opened directly makes no request. After in-app navigation, or when the page does not have the
//     rates, one request per page load.
//   - `ready` tells "not known yet" from "not live", `failed` tells "could not be asked" from "not live": a page shows the
//     404 page (noindex) only for the latter. After a failure what the page itself said stays valid, without a tool whose
//     rates are missing.
//   - Menus never ask: the Worker puts <meta name="mh-tools"> into the page while a tool is live (toolsInMenu),
//     and mh-drawing-check, mh-bend-data, mh-replacement-parts and mh-design-offices while those pages are (toolLinks).
//   - Entered values travel in the address of the quote page (?calc=<id>&<field>=<value>): numbers and list ids only,
//     checked again with the tool's definition before they reach the form. A definition (tables, formulas) is loaded by its
//     page and the hand-over only (src/lib/toolDefs.ts), never by the header.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { BEND_DATA_SLUGS } from '../../middleware/bend-data/slugs';
import { DRAWING_CHECK_SLUGS } from '../../middleware/drawing-check/slugs';
import { DESIGN_OFFICES_SLUGS } from '../../middleware/design-offices/slugs';
import { REPLACEMENT_SLUGS } from '../../middleware/replacement-parts/slugs';
import { BEND_DATA_NAV, DESIGN_OFFICES_NAV, DRAWING_CHECK_NAV, REPLACEMENT_NAV, TOOLS_NAV } from '../../middleware/nav';
import type { ToolRate } from '../../middleware/tools/rates';
import { isToolId, NEEDS_RATES, USES_RATES, type ToolId } from '../../middleware/tools/slugs';
import type { ToolsText } from '../../middleware/tools/types';
import type { Lang } from '../../middleware/types';

export const TOOLS_URL = '/api/tools';
const TIMEOUT_MS = 4000;

export interface ToolsState {
  ready: boolean;
  /** The last request failed: a tool that is not in `live` may still be live. */
  failed?: true;
  live: readonly ToolId[];
  rates: readonly ToolRate[];
}

const START: ToolsState = Object.freeze({ ready: false, live: [], rates: [] });
let store: ToolsState = START;
let request: Promise<ToolsState> | null = null;
const listeners = new Set<() => void>();

function publish(next: ToolsState): ToolsState {
  store = next;
  for (const listener of listeners) listener();
  return store;
}

/** The state of an answer, or null when it does not have the expected shape. */
export function parseTools(body: unknown): ToolsState | null {
  const b = body as { v?: unknown; live?: unknown; rates?: unknown } | null;
  if (typeof b !== 'object' || b === null || b.v !== 1 || !Array.isArray(b.live) || !Array.isArray(b.rates)) return null;
  return { ready: true, live: b.live.filter(isToolId), rates: b.rates as ToolRate[] };
}

const metaOf = (name: string): string => (typeof document === 'undefined' ? '' : document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? '');

/** What the page says about itself; null without a live tool. `complete`: no request is needed. */
function toolsOfPage(): { state: ToolsState; complete: boolean } | null {
  const live = metaOf('mh-tools').split(' ').filter(isToolId);
  if (live.length === 0) return null;
  let rates: readonly ToolRate[] | null = null;
  try {
    rates = parseTools({ v: 1, live, rates: JSON.parse(metaOf('mh-tool-rates')) })?.rates ?? null;
  } catch {
    // the page does not have the rates
  }
  const usable = rates && rates.length > 0 ? live : live.filter((id) => !NEEDS_RATES.has(id));
  const complete = usable.length === live.length && (rates !== null || !live.some((id) => USES_RATES.has(id)));
  return { state: { ready: true, live: usable, rates: rates ?? [] }, complete };
}

/** Reads the page, else asks, once per page load; after a failure the next component that mounts asks again. Never throws. */
export function loadTools(): Promise<ToolsState> {
  request ??= (async () => {
    const page = toolsOfPage();
    if (page?.complete) return publish(page.state);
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
    return publish(next ?? { ready: true, live: [], rates: [], ...page?.state, failed: true });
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

/** The live tools the page itself names, without a request; [] when it came without a live tool. */
export const toolsOnPage = (): ToolId[] => metaOf('mh-tools').split(' ').filter(isToolId);

/** True when the page came with the sign that at least one calculator is live. */
export function toolsInMenu(): boolean {
  return metaOf('mh-tools') !== '';
}

/** The links of the live tools for a menu; `path` without the language folder, as in design/nav.ts. */
export function toolLinks(lang: string): Array<{ path: string; key: string; label: string }> {
  return [
    ...(toolsInMenu() ? [TOOLS_NAV] : []),
    ...(metaOf('mh-drawing-check') !== '' && lang in DRAWING_CHECK_SLUGS ? [{ path: `/tools/${DRAWING_CHECK_SLUGS[lang as Lang]}`, ...DRAWING_CHECK_NAV }] : []),
    ...(metaOf('mh-bend-data') !== '' && lang in BEND_DATA_SLUGS ? [{ path: `/tools/${BEND_DATA_SLUGS[lang as Lang]}`, ...BEND_DATA_NAV }] : []),
    ...(metaOf('mh-replacement-parts') !== '' && lang in REPLACEMENT_SLUGS ? [{ path: `/${REPLACEMENT_SLUGS[lang as Lang]}`, ...REPLACEMENT_NAV }] : []),
    ...(metaOf('mh-design-offices') !== '' && lang in DESIGN_OFFICES_SLUGS ? [{ path: `/${DESIGN_OFFICES_SLUGS[lang as Lang]}`, ...DESIGN_OFFICES_NAV }] : []),
  ];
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

/** null while the language file loads; '' loads nothing. */
export function useToolsText(lang: string): ToolsText | null {
  const [text, setText] = useState<ToolsText | null>(() => texts.get(lang) ?? null);
  useEffect(() => {
    let live = true;
    setText(texts.get(lang) ?? null);
    if (!lang) return undefined;
    loadToolsText(lang).then((loaded) => { if (live) setText(loaded); }, () => { /* the next visit asks again */ });
    return () => { live = false; };
  }, [lang]);
  // A file that is already there counts in the first render, so a line made of it does not arrive later.
  return texts.get(lang) ?? (lang ? text : null);
}
