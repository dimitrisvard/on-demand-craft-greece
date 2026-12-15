// Service sub-pages (SEO work order 2026-12-15, Phase 6.2 "New sub-pages"): writes every generated file of the seven
// process pages from the reviewed page texts in docs/seo-audit-2026-12-15/service-subs/:
//   en-reviewed.json       the English pages as the write-and-review workflow returned them (array of 7 objects:
//                          id, slug, name, h1, metaTitle, metaDescription, lead, sections, faq, materials, standards,
//                          relatedArticles, ...)
//   <lang>.json            a translated language: the same array shape with the words and an ASCII slug per page
//                          (materials, standards and relatedArticles come from English and are ignored here)
// Outputs
//   middleware/data/serviceSubs-i18n/<lang>.json   words per language (only complete languages)
//   middleware/data/serviceSubs-i18n/index.ts      one import per complete language
//   middleware/data/serviceSubs.ts                 SERVICE_SUB_SLUGS, SERVICE_SUB_LINKS, SERVICE_SUB_PAGES_LASTMOD
//   middleware/data/poolStandards.json             the pool entries the pages cite and those namedStandards.ts lists
//                                                  (read from the live pool)
//   middleware/data/serviceSubGuides.json          per page, the related articles in every published language
// A language is complete when all seven pages are present with an ASCII slug, five sections in the order
// what, make, design, materials, tolerances and four FAQ items. Rerun after any text changes or new article
// language versions:
//   SEO_REPAIR_WORK=<dir> <runner> scripts/seo-repair/fetch.ts && <runner> scripts/seo-repair/service-subs.ts [YYYY-MM-DD]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NAMED_STANDARDS } from '../../middleware/data/namedStandards';

const ROOT = process.cwd();
const SRC = join(ROOT, 'docs/seo-audit-2026-12-15/service-subs');
const DATA = join(ROOT, 'middleware/data');
const WORK = process.env.SEO_REPAIR_WORK ?? '';
if (!WORK) throw new Error('SEO_REPAIR_WORK is not set');
const LASTMOD = process.argv[2] ?? new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(LASTMOD)) throw new Error(`bad date ${LASTMOD}`);

const IDS = ['cnc-milling', 'cnc-turning', 'laser-cutting', 'sheet-metal-bending', 'welding', 'anodizing', 'powder-coating'] as const;
const LANGS = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'] as const;
const KEYS = ['what', 'make', 'design', 'materials', 'tolerances'];
const MATERIALS = new Set(['aluminium-6061', 'aluminium-6082', 'aluminium-7075', 'stainless-steel-304', 'stainless-steel-316l',
  'structural-steel-s235-s355', 'steel-c45', 'titanium-grade-5', 'brass-cuzn39pb3', 'copper-cu-etp', 'pom-acetal', 'peek', 'pa12-nylon']);

type Section = { key: string; h2: string; paragraphs: string[]; bullets?: string[]; table?: { caption: string; head: string[]; rows: string[][] } };
type Page = {
  id: string; slug: string; name: string; h1: string; metaTitle: string; metaDescription: string; lead: string;
  sections: Section[]; faq: Array<{ q: string; a: string }>; materials?: string[]; standards?: string[]; relatedArticles?: string[];
};

const problems: string[] = [];
function check(lang: string, pages: Page[]): boolean {
  const before = problems.length;
  for (const id of IDS) {
    const p = pages.find((x) => x.id === id);
    if (!p) { problems.push(`${lang}/${id}: missing`); continue; }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug)) problems.push(`${lang}/${id}: slug "${p.slug}" is not ASCII`);
    if (lang === 'en' && p.slug !== id) problems.push(`en/${id}: English slug must be the id`);
    if (p.sections.map((s) => s.key).join() !== KEYS.join()) problems.push(`${lang}/${id}: sections ${p.sections.map((s) => s.key).join()}`);
    if (p.faq.length !== 4) problems.push(`${lang}/${id}: ${p.faq.length} FAQ items`);
    for (const f of ['name', 'h1', 'metaTitle', 'metaDescription', 'lead'] as const) if (!p[f]?.trim()) problems.push(`${lang}/${id}: empty ${f}`);
    if (p.metaTitle.length > 60) problems.push(`${lang}/${id}: metaTitle ${p.metaTitle.length} > 60`);
    if (p.metaDescription.length < 110 || p.metaDescription.length > 160) problems.push(`${lang}/${id}: metaDescription ${p.metaDescription.length}`);
    for (const s of p.sections) {
      if (s.table && s.table.rows.some((r) => r.length !== s.table!.head.length)) problems.push(`${lang}/${id}/${s.key}: table row width`);
    }
  }
  const slugs = pages.map((p) => p.slug);
  if (new Set(slugs).size !== slugs.length) problems.push(`${lang}: duplicate slugs`);
  return problems.length === before;
}

const text = (p: Page) => ({
  slug: p.slug, name: p.name, h1: p.h1, metaTitle: p.metaTitle, metaDescription: p.metaDescription, lead: p.lead,
  sections: p.sections.map((s) => ({ key: s.key, h2: s.h2, paragraphs: s.paragraphs, ...(s.bullets?.length ? { bullets: s.bullets } : {}), ...(s.table ? { table: s.table } : {}) })),
  faq: p.faq.map((f) => ({ q: f.q, a: f.a })),
});

// 1 languages
const en = JSON.parse(readFileSync(join(SRC, 'en-reviewed.json'), 'utf8')) as Page[];
if (!check('en', en)) throw new Error(`English is incomplete:\n${problems.join('\n')}`);
const complete: Record<string, Page[]> = { en };
for (const lang of LANGS.slice(1)) {
  const f = join(SRC, `${lang}.json`);
  if (!existsSync(f)) continue;
  const pages = JSON.parse(readFileSync(f, 'utf8')) as Page[];
  if (check(lang, pages)) complete[lang] = pages;
}
const langs = LANGS.filter((l) => complete[l]);
for (const lang of langs) {
  const out = Object.fromEntries(IDS.map((id) => [id, text(complete[lang].find((p) => p.id === id)!)]));
  writeFileSync(join(DATA, 'serviceSubs-i18n', `${lang}.json`), `${JSON.stringify(out, null, 2)}\n`);
}
writeFileSync(join(DATA, 'serviceSubs-i18n', 'index.ts'), `// GENERATED by scripts/seo-repair/service-subs.ts: one import per complete language file. Do not edit by hand.
// Used by the Worker renderer (middleware/renderers/serviceSub.ts); React loads one language at a time
// (src/lib/serviceSubsText.ts).
import type { ServiceSubsText } from './types';
${langs.map((l) => `import ${l} from './${l}.json';`).join('\n')}

const TEXTS: Record<string, ServiceSubsText> = {
${langs.map((l) => `  ${l}: ${l} as unknown as ServiceSubsText,`).join('\n')}
};

/** The sub-page texts of a language, or null when the language has no complete file. */
export function serviceSubsText(lang: string): ServiceSubsText | null {
  return TEXTS[lang] ?? null;
}
`);

// 2 links (from English)
const pool = await (await fetch(`https://www.micronshub.eu/rest/v1/outbound_link_pool?status=eq.active&select=id,publisher,kind,title,url,url_by_lang`, {
  headers: { apikey: 'microns-public-anon-key' },
})).json() as Array<{ id: string; publisher: string; kind: string; title: string; url: string; url_by_lang: Record<string, string> | string }>;
const poolById = new Map(pool.map((p) => [p.id, p]));
type Row = { translation_id: string | null; language: string; slug: string; status: string; title: string };
const rows = JSON.parse(readFileSync(join(WORK, 'index.json'), 'utf8')) as Row[];
const enRows = JSON.parse(readFileSync(join(WORK, 'en.json'), 'utf8')) as Row[];
const all = [...rows, ...enRows.map((r) => ({ ...r, language: 'en' }))].filter((r) => r.status === 'published' && r.translation_id);

const links: Record<string, { materials: string[]; standards: string[]; articles: string[] }> = {};
for (const p of en) {
  const materials = (p.materials ?? []).filter((m) => MATERIALS.has(m));
  const standards = (p.standards ?? []).filter((s) => poolById.has(s));
  const articles = (p.relatedArticles ?? []).filter((t) => all.some((r) => r.translation_id === t && r.language === 'en'));
  for (const m of p.materials ?? []) if (!MATERIALS.has(m)) problems.push(`en/${p.id}: unknown material ${m} dropped`);
  for (const s of p.standards ?? []) if (!poolById.has(s)) problems.push(`en/${p.id}: standard ${s} not active in the pool, dropped`);
  for (const t of p.relatedArticles ?? []) if (!articles.includes(t)) problems.push(`en/${p.id}: article ${t} has no published English version, dropped`);
  links[p.id] = { materials, standards, articles };
}

/** Designation as the list prints it: the standard number with its edition, else publisher and title. */
function designation(e: { publisher: string; kind: string; title: string; url: string }): string {
  const t = e.title.replace(/\s+/g, ' ').trim();
  const iso = t.match(/^((?:EN ISO|ISO\/ASTM|ISO\/IEC|ISO|EN|IEC) [0-9][0-9A-Z\-/.]*(?::\d{4})?)/);
  if (iso) return iso[1];
  const lead = t.match(/^((?:ASTM|SAE) [A-Z]+ ?[0-9][0-9A-Z/\-]*)/);
  if (lead) return lead[1];
  if (/ASTM/.test(e.publisher)) {
    const ed = e.url.match(/\/([a-z])0*(\d+)(?:_[a-z0-9]+)?-(\d{2})\.html/i);
    const num = t.match(/^([A-Z]\d+(?:\/[A-Z]\d+M)?)/);
    return `ASTM ${num ? num[1] : ''}${ed ? `-${ed[3]}` : ''}`.trim();
  }
  return e.publisher;
}
const cleanTitle = (e: { title: string }, name: string) => {
  const t = e.title.replace(/\s+/g, ' ').trim();
  let rest = t.startsWith(name) ? t.slice(name.length).trim() : t.replace(/^[A-Z]\d+(?:\/[A-Z]\d+M)? /, '');
  // "ASTM B348/B348M-25 B348/B348M Standard ...", "SAE AMS2488F AMS2488F: Anodic ...": drop the repeated designation
  rest = rest.replace(/^(?:[A-Z]+ ?[0-9][0-9A-Z/\-]*:? )+(?=[A-Z][a-z])/, '');
  return rest.replace(/ - TWI$/, '').replace(/^Standard /, 'Standard ');
};
// The sub-pages' standards and those the static page texts name (middleware/data/namedStandards.ts).
const used = [...new Set([...Object.values(links).flatMap((l) => l.standards), ...NAMED_STANDARDS.map((s) => s.id)])].sort();
for (const id of used) if (!poolById.has(id)) throw new Error(`standard ${id} is not active in the pool`);
const poolStandards = Object.fromEntries(used.map((id) => {
  const e = poolById.get(id)!;
  const byLang = typeof e.url_by_lang === 'string' ? JSON.parse(e.url_by_lang || '{}') : (e.url_by_lang ?? {});
  const name = designation(e);
  return [id, { name, publisher: e.publisher, title: cleanTitle(e, name), url: e.url, ...(Object.keys(byLang).length ? { urlByLang: byLang } : {}) }];
}));
writeFileSync(join(DATA, 'poolStandards.json'), `${JSON.stringify(poolStandards, null, 2)}\n`);

const guides = Object.fromEntries(IDS.map((id) => [id, links[id].articles.map((t) => Object.fromEntries(
  all.filter((r) => r.translation_id === t).map((r) => [r.language, { slug: r.slug, title: r.title }]),
))]));
writeFileSync(join(DATA, 'serviceSubGuides.json'), `${JSON.stringify(guides, null, 2)}\n`);

// 3 serviceSubs.ts blocks
const q = (s: string) => (/^[a-z]+$/.test(s) ? s : `'${s}'`);
const slugsBlock = `export const SERVICE_SUB_SLUGS: Partial<Record<Lang, Record<ServiceSubId, string>>> = {\n${langs.map((l) => `  ${l}: {\n${IDS.map((id) => `    ${q(id)}: '${complete[l].find((p) => p.id === id)!.slug}',`).join('\n')}\n  },`).join('\n')}\n};`;
const linksBlock = `export const SERVICE_SUB_LINKS: Record<ServiceSubId, { materials: MaterialSlug[]; standards: string[]; articles: string[] }> = {\n${IDS.map((id) => {
  const l = links[id];
  const arr = (xs: string[]) => `[${xs.map((x) => `'${x}'`).join(', ')}]`;
  return `  ${q(id)}: {\n    materials: ${arr(l.materials)},\n    standards: ${arr(l.standards)},\n    articles: ${arr(l.articles)},\n  },`;
}).join('\n')}\n};`;
const tsPath = join(DATA, 'serviceSubs.ts');
let ts = readFileSync(tsPath, 'utf8');
const replaceBlock = (name: string, block: string) => {
  const re = new RegExp(`export const ${name}:[^=]*= (?:\\{\\};|\\{\\n[\\s\\S]*?\\n\\};)`);
  if (!re.test(ts)) throw new Error(`block ${name} not found`);
  ts = ts.replace(re, block);
};
replaceBlock('SERVICE_SUB_SLUGS', slugsBlock);
replaceBlock('SERVICE_SUB_LINKS', linksBlock);
ts = ts.replace(/export const SERVICE_SUB_PAGES_LASTMOD = '[^']*';/, `export const SERVICE_SUB_PAGES_LASTMOD = '${LASTMOD}';`);
writeFileSync(tsPath, ts);

console.log(`languages: ${langs.join(' ')}; standards: ${used.length}; lastmod ${LASTMOD}`);
if (problems.length) console.log(`notes:\n${problems.join('\n')}`);
