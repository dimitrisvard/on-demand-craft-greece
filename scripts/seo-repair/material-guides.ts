// Writes middleware/data/materialGuides.json: for each material page, the comparison articles that discuss it
// (SEO work order 2026-12-15, Phase 6.2 "a link to the comparison article of that material where one exists"),
// with the slug and title of every published language version. The material pages are static (no database
// lookup), so the links come from this file; rerun after titles change or new language versions appear:
//   SEO_REPAIR_WORK=<dir> <runner> scripts/seo-repair/fetch.ts && ... scripts/seo-repair/material-guides.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WORK = process.env.SEO_REPAIR_WORK ?? '';
if (!WORK) throw new Error('SEO_REPAIR_WORK is not set');

/** Material page -> translation groups of its comparison articles (English slug in the comment). */
const GUIDES: Record<string, string[]> = {
  'aluminium-6061': ['16fc4c26-ad57-4d3a-9028-44dac2289b68'], // aluminum-6061-t6-vs-7075-t6-when-to-pay-for-the-extra-strength
  'aluminium-7075': ['16fc4c26-ad57-4d3a-9028-44dac2289b68'],
  'stainless-steel-304': ['7c224b47-5517-4f87-8cf4-109df208fee5'], // stainless-steel-304-vs-316l-the-marine-environment-test
  'stainless-steel-316l': ['7c224b47-5517-4f87-8cf4-109df208fee5'],
  'titanium-grade-5': ['1368415d-0c83-4e05-9e0e-67e1710bd997'], // titanium-grade-5-vs-grade-2-machinability-and-medical-applications
  'pom-acetal': ['7739d26c-8434-402d-9943-b437b0b71d2a', '0f63f93c-2dff-4e82-a0df-057646b140de'], // acetron-gp-vs-delrin, pom-c-vs-nylon-6-6
  'peek': ['dd81ef34-23eb-49ef-87d8-1c548dc861c5'], // peek-vs-ultem-high-performance-plastics-for-aerospace-components
  'brass-cuzn39pb3': ['15b64b39-af3a-4599-8fc5-ef5f25d0f104'], // brass-c360-why-it-s-the-king-of-high-speed-screw-machining
  'copper-cu-etp': ['e867c90a-88f4-447a-94e8-dd6b26688f85'], // copper-c110-vs-c101-thermal-conductivity-for-heat-sinks
};

type Row = { translation_id: string | null; language: string; slug: string; status: string; title: string };
const rows = JSON.parse(readFileSync(join(WORK, 'index.json'), 'utf8')) as Row[];
const en = JSON.parse(readFileSync(join(WORK, 'en.json'), 'utf8')) as Row[];
const all = [...rows, ...en.map((r) => ({ ...r, language: 'en' }))];

const out: Record<string, Array<Record<string, { slug: string; title: string }>>> = {};
for (const [material, groups] of Object.entries(GUIDES)) {
  out[material] = groups.map((tid) => {
    const byLang: Record<string, { slug: string; title: string }> = {};
    for (const r of all) if (r.translation_id === tid && r.status === 'published') byLang[r.language] = { slug: r.slug, title: r.title };
    if (!byLang.en) throw new Error(`no published English article for ${tid}`);
    return Object.fromEntries(Object.entries(byLang).sort(([a], [b]) => a.localeCompare(b)));
  });
}
writeFileSync(join(process.cwd(), 'middleware/data/materialGuides.json'), JSON.stringify(out, null, 1) + '\n');
console.log(Object.entries(out).map(([m, g]) => `${m}: ${g.map((x) => Object.keys(x).length).join('+')} languages`).join('\n'));
