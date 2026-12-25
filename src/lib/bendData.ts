// Bend data page in React (roadmap WP 10.5): texts of one language (a lazy chunk each) and the values. The values come
// with the page (meta mh-bend-rules) or, after in-app navigation, from the JSON download. Neither exists while the page is
// not live, and data/bend-rules.json is never imported here, so no example value reaches a browser.
import { useEffect, useState } from 'react';
import { usableBendData, type BendData } from '../../middleware/bend-data/rules';
import { JSON_NAME } from '../../middleware/bend-data/names';
import { BEND_DATA_FILES_PATH } from '../../middleware/bend-data/slugs';
import type { BendDataText } from '../../middleware/bend-data/types';

const TIMEOUT_MS = 6000;
const metaOf = (name: string): string | null => (typeof document === 'undefined' ? null : document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null);

export const bendDataOnPage = (): boolean => metaOf('mh-bend-data') !== null;

const loaders = import.meta.glob<{ default: unknown }>('../../middleware/bend-data/i18n/*.json');
const texts = new Map<string, BendDataText>();
const fileOf = (lang: string): string => `../../middleware/bend-data/i18n/${lang}.json`;

async function loadText(lang: string): Promise<BendDataText> {
  const hit = texts.get(lang);
  if (hit) return hit;
  const text = (await (loaders[fileOf(lang)] ?? loaders[fileOf('en')])()).default as BendDataText;
  texts.set(lang, text);
  return text;
}

/** null while the language file loads, and for `lang` null (nothing is loaded then). */
export function useBendDataText(lang: string | null): BendDataText | null {
  const [text, setText] = useState<BendDataText | null>(() => (lang ? texts.get(lang) ?? null : null));
  useEffect(() => {
    let live = true;
    setText(lang ? texts.get(lang) ?? null : null);
    if (lang) loadText(lang).then((loaded) => { if (live) setText(loaded); }, () => { /* the next visit asks again */ });
    return () => { live = false; };
  }, [lang]);
  return text;
}

export type BendState = BendData | 'loading' | 'off' | 'failed';

function dataOfPage(): BendData | null {
  try {
    return usableBendData(JSON.parse(metaOf('mh-bend-rules') ?? 'null'));
  } catch {
    return null;
  }
}

async function askData(): Promise<BendState> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BEND_DATA_FILES_PATH}${JSON_NAME}`, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: abort.signal });
    if (res.status === 404) return 'off';
    return (res.ok ? usableBendData(await res.json()) : null) ?? 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}

/** The values, 'off' when the page does not exist, 'failed' when that could not be asked; `again` asks once more. */
export function useBendData(): { state: BendState; again: () => void } {
  const [state, setState] = useState<BendState>(() => dataOfPage() ?? 'loading');
  useEffect(() => {
    if (state !== 'loading') return undefined;
    let live = true;
    void askData().then((next) => { if (live) setState(next); });
    return () => { live = false; };
  }, [state]);
  return { state, again: () => setState('loading') };
}
