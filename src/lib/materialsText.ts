// Material page texts for the React pages: one language file at a time (a lazy chunk per language), so a visitor
// never downloads the other languages. The Worker reads the same files through the registry
// (middleware/data/materials-i18n/index.ts).
import { useEffect, useState } from 'react';
import type { MaterialsText } from '../../middleware/data/materials-i18n/types';
import { materialsLangFor } from '../../middleware/data/materialSlugs';

const loaders = import.meta.glob<{ default: unknown }>('../../middleware/data/materials-i18n/*.json');
const cache = new Map<string, MaterialsText>();

const fileOf = (lang: string) => `../../middleware/data/materials-i18n/${lang}.json`;

/** The texts of `lang`, or English when the language has no complete file. */
export async function loadMaterialsText(lang: string): Promise<MaterialsText> {
  const use = loaders[fileOf(lang)] ? materialsLangFor(lang) : 'en';
  const hit = cache.get(use);
  if (hit) return hit;
  const text = (await loaders[fileOf(use)]()).default as MaterialsText;
  cache.set(use, text);
  return text;
}

/** null while the language file loads. */
export function useMaterialsText(lang: string): MaterialsText | null {
  const [text, setText] = useState<MaterialsText | null>(() => cache.get(materialsLangFor(lang)) ?? null);
  useEffect(() => {
    let live = true;
    setText(cache.get(materialsLangFor(lang)) ?? null);
    loadMaterialsText(lang).then((loaded) => { if (live) setText(loaded); });
    return () => { live = false; };
  }, [lang]);
  return text;
}
