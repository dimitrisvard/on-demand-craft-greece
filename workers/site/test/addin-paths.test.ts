// The addresses in the text files of the Fusion add-in (apps/fusion-addin, roadmap WP 10.6) are the ones of the website.
import { expect, it } from 'vitest';
import { legalPath } from '../../../middleware/legal';
import { localizedPath } from '../../../middleware/slugs';
import { LANGUAGES } from '../../../middleware/types';

const NODE_FS: string = 'node:fs';

it.each(LANGUAGES)('%s', async (lang) => {
  const { readFileSync } = (await import(NODE_FS)) as { readFileSync(file: URL, encoding: 'utf8'): string };
  const file = new URL(`../../../apps/fusion-addin/MicronsHubQuote/lib/i18n/${lang}.json`, (import.meta as unknown as { url: string }).url);
  const t = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
  expect([t.quote_path, t.privacy_path]).toEqual([localizedPath(lang, 'quote'), legalPath(lang, 'privacy-policy')]);
});
