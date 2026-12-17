// Reads the existing translation rows of every English article (public read-only REST, GET only) into tx/tr.json.
// Run after ../fetch.ts (which refreshes en.json, index.json and pool.json).
//   SEO_REPAIR_WORK=<dir> node tx-fetch.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TX } from './tx-lib';

const ORIGIN = 'https://www.micronshub.eu/rest/v1';
const KEY = 'microns-public-anon-key'; // public constant (src/integrations/supabase/data-url.ts)

function get(path: string): unknown[] {
  const out = execFileSync('curl', ['-sS', '--fail', '-H', `apikey: ${KEY}`, `${ORIGIN}/${path}`], { maxBuffer: 512 * 1024 * 1024 }).toString('utf8');
  return JSON.parse(out) as unknown[];
}

mkdirSync(TX, { recursive: true });
const rows: unknown[] = [];
for (let off = 0; ; off += 100) {
  const part = get(`articles?select=id,translation_id,language,slug,title,content,excerpt,meta_title,meta_description,updated_at,status&language=neq.en&order=id&offset=${off}&limit=100`);
  rows.push(...part);
  if (part.length < 100) break;
}
writeFileSync(join(TX, 'tr.json'), JSON.stringify(rows));
console.log(`translation rows ${rows.length} -> ${join(TX, 'tr.json')}`);
