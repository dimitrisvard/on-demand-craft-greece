// Service sub-page texts for React: one language file at a time (a lazy chunk per language). The Worker reads the
// same files through the registry (middleware/data/serviceSubs-i18n/index.ts).
import { useEffect, useState } from 'react';
import type { ServiceSubsText } from '../../middleware/data/serviceSubs-i18n/types';

const loaders = import.meta.glob<{ default: unknown }>('../../middleware/data/serviceSubs-i18n/*.json');
const cache = new Map<string, ServiceSubsText | null>();
const fileOf = (lang: string) => `../../middleware/data/serviceSubs-i18n/${lang}.json`;

/** The texts of `lang`, or null when the language has no file. */
export async function loadServiceSubsText(lang: string): Promise<ServiceSubsText | null> {
  if (cache.has(lang)) return cache.get(lang) ?? null;
  const load = loaders[fileOf(lang)];
  const text = load ? ((await load()).default as ServiceSubsText) : null;
  cache.set(lang, text);
  return text;
}

/** undefined while the language file loads, null when the language has none. */
export function useServiceSubsText(lang: string): ServiceSubsText | null | undefined {
  const [text, setText] = useState<ServiceSubsText | null | undefined>(() => (cache.has(lang) ? cache.get(lang) : undefined));
  useEffect(() => {
    let live = true;
    setText(cache.has(lang) ? cache.get(lang) : undefined);
    loadServiceSubsText(lang).then((loaded) => { if (live) setText(loaded); });
    return () => { live = false; };
  }, [lang]);
  // A file that is already there counts in the first render, so a line made of it does not arrive later.
  return cache.has(lang) ? cache.get(lang) : text;
}
