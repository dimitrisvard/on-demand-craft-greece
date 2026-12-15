// Writes middleware/data/industryGuides.json: for each block of the industries page, three articles that match the
// sector (SEO work order 2026-12-15, Phase 6.2: "Each industry block links two or three matching articles"), with the
// slug and title of every published language version. Articles are ranked by the sector's terms in the English slug,
// so every language links the same three translation groups. The industries page needs no database lookup for them;
// rerun after new articles or slug changes:
//   SEO_REPAIR_WORK=<dir> <runner> scripts/seo-repair/fetch.ts && ... scripts/seo-repair/industry-guides.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WORK = process.env.SEO_REPAIR_WORK ?? '';
if (!WORK) throw new Error('SEO_REPAIR_WORK is not set');

/** Industry anchor (INDUSTRY_ANCHORS in contentPageLabels.ts) -> terms of its English article slugs, strongest first. */
const TERMS: Record<string, string[]> = {
  aerospace: ['aerospace', '7075', 'inconel', 'superalloy', 'titanium-grade', 'anodiz'],
  automotive: ['automotive', 'zinc-nickel', 'die-cast', 'stamping', 'cadmium', 'press'],
  medical: ['medical', 'implant', '316l', 'passivation', 'titanium', 'peek'],
  robotics: ['robot', 'automation', 'gear', 'bushing', 'pom', 'acetal'],
  electronics: ['electrical', 'connector', 'heat-sink', 'chassis', 'solder', 'copper'],
  energy: ['energy', 'oil-gas', 'hastelloy', 'chemistry', 'corrosion', 'downhole'],
  'consumer-goods': ['cosmetic', 'consumer', 'vapor-polish', 'texture', 'snap', 'injection'],
  'industrial-equipment': ['weld', 'stress-reliev', 'tool-steel', 'stamping-dies', 'hydraulic', 'shaft'],
  research: ['prototyp', 'tolerance', 'surface-roughness', 'vacuum', 'ceramic', 'peek'],
  marine: ['marine', 'galvanic', '316l', 'salt', 'conveyor', 'uhmw'],
};
const PER_BLOCK = 3;

type Row = { translation_id: string | null; language: string; slug: string; status: string; title: string };
const rows = JSON.parse(readFileSync(join(WORK, 'index.json'), 'utf8')) as Row[];
const en = (JSON.parse(readFileSync(join(WORK, 'en.json'), 'utf8')) as Row[]).filter((r) => r.status === 'published' && r.translation_id);
const all = [...rows, ...en.map((r) => ({ ...r, language: 'en' }))];

const langCount = new Map<string, number>();
for (const x of all) if (x.status === 'published' && x.translation_id) langCount.set(x.translation_id, (langCount.get(x.translation_id) ?? 0) + 1);
const complete = (tid: string) => (langCount.get(tid) ?? 0) >= 14;
const used = new Set<string>();
const out: Record<string, Array<Record<string, { slug: string; title: string }>>> = {};
for (const [anchor, terms] of Object.entries(TERMS)) {
  const scored = en
    .map((r) => ({ r, score: terms.reduce((s, t, i) => s + (r.slug.includes(t) ? terms.length - i : 0), 0) }))
    .filter((x) => x.score > 0)
    // Prefer articles in all 14 languages (every version of the page gets the same three links), then articles no
    // other block links yet (the page links as many different guides as it can), then the best match.
    .sort((a, b) => (Number(complete(b.r.translation_id!)) - Number(complete(a.r.translation_id!)))
      || (Number(used.has(a.r.translation_id!)) - Number(used.has(b.r.translation_id!)))
      || b.score - a.score || a.r.slug.localeCompare(b.r.slug))
    .slice(0, PER_BLOCK);
  out[anchor] = scored.map(({ r }) => {
    used.add(r.translation_id!);
    const byLang: Record<string, { slug: string; title: string }> = {};
    for (const x of all) if (x.translation_id === r.translation_id && x.status === 'published') byLang[x.language] = { slug: x.slug, title: x.title };
    return Object.fromEntries(Object.entries(byLang).sort(([a], [b]) => a.localeCompare(b)));
  });
}
writeFileSync(join(process.cwd(), 'middleware/data/industryGuides.json'), JSON.stringify(out, null, 1) + '\n');
for (const [anchor, groups] of Object.entries(out)) console.log(`${anchor}: ${groups.map((g) => `${g.en.slug} (${Object.keys(g).length})`).join(' | ')}`);
