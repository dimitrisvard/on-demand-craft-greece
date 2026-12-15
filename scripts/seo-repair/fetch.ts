// Refreshes the inputs of the repair from the public read-only REST (GET only): the published English rows with
// their content, the index of every article (id, translation_id, language, slug, status, title) and the pool.
//   SEO_REPAIR_WORK=<dir> node fetch.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WORK } from './lib';

const ORIGIN = 'https://www.micronshub.eu/rest/v1';
const KEY = 'microns-public-anon-key'; // public constant (src/integrations/supabase/data-url.ts)

function get(path: string): unknown[] {
  const out = execFileSync('curl', ['-sS', '--fail', '-H', `apikey: ${KEY}`, `${ORIGIN}/${path}`], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
  return JSON.parse(out) as unknown[];
}
function paged(path: string, page = 200): unknown[] {
  const rows: unknown[] = [];
  for (let off = 0; ; off += page) {
    const part = get(`${path}&order=id&offset=${off}&limit=${page}`);
    rows.push(...part);
    if (part.length < page) return rows;
  }
}

mkdirSync(WORK, { recursive: true });
const en = paged('articles?select=id,slug,language,translation_id,title,meta_title,meta_description,excerpt,content,created_at,updated_at,status&language=eq.en&status=eq.published', 50);
const index = paged('articles?select=id,translation_id,language,slug,status,title', 1000);
const pool = get('outbound_link_pool?select=*&limit=1000');
writeFileSync(join(WORK, 'en.json'), JSON.stringify(en));
writeFileSync(join(WORK, 'index.json'), JSON.stringify(index));
writeFileSync(join(WORK, 'pool.json'), JSON.stringify(pool));
console.log(`en ${en.length}, index ${index.length}, pool ${pool.length} -> ${WORK}`);
