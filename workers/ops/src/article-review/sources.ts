// What an article may state as a fact (roadmap WP 7.1): the lines the generator is given and the fact check compares
// with. Every line says one thing and stands for itself, so that a quote of it is a proof.
//
//   confirmed facts   docs/rebuild/FACTS.md, only rows whose status is exactly **confirmed**
//   material pages    the reference values of the site's own material pages (each with its basis)
//   source pool       outbound_link_pool: the publications an article may link to, and what the owner noted they support
//   named standards   designation, publisher and title of the standards the site's pages name
//
// Rules
//   - No figure of a quote, an order or a customer is a source, not even as a range: nothing here reads those tables.
//   - A publication proves that it exists and what it is about, never a value from inside a paid standard.
//   - Only what fits the text is handed over; the confirmed facts always are.

import { MATERIALS, type Material } from '../../../../middleware/data/materials';
import materialsEn from '../../../../middleware/data/materials-i18n/en.json';
import poolStandards from '../../../../middleware/data/poolStandards.json';
import facts from '../../../../docs/rebuild/FACTS.md';
import type { Db, Row } from '../db/postgrest';
import { selectAll } from '../content/paged';
import { rankByOverlap } from '../content/generate-prompt';
import { checkables, oneLine, standardOf } from './segments';

export interface Source {
  id: string;
  /** For the editor: where the proof stands. */
  name: string;
  lines: string[];
}

const MATERIALS_MAX = 6;
const POOL_MAX = 10;

/** Rows `| F-nn | text | **confirmed** |` of the facts file. */
export function confirmedFacts(markdown: string): Source[] {
  return [...markdown.matchAll(/^\| (F-\d+) \| (.+) \| \*\*confirmed\*\* \|\s*$/gm)].map((m) => ({ id: m[1], name: `Confirmed facts, ${m[1]}`, lines: [oneLine(m[2].replace(/\*\*|`/g, ''))] }));
}

type MaterialText = { name: string; shortName: string; condition?: string; basis?: Record<string, string>; tolerances?: string; processingNotes?: string[] };
const LABELS = materialsEn.labels as unknown as { property: Record<string, string>; valueWords: Record<string, string> };
const TEXTS = materialsEn.materials as unknown as Record<string, MaterialText | undefined>;

function materialSource(m: Material): Source | null {
  const t = TEXTS[m.slug];
  if (!t) return null;
  const words = (v: string): string => v.replace(/\{(\w+)\}/g, (_, w: string) => LABELS.valueWords[w] ?? w);
  return {
    id: `material:${m.slug}`,
    name: `Material page, ${t.name}`,
    lines: [
      ...m.properties.map((p) => `${t.name}, ${LABELS.property[p.id]}: ${words(p.value)} ${p.unit}${t.basis?.[p.id] ? ` (${t.basis[p.id]})` : ''}`),
      ...m.designations.filter((d) => d.value).map((d) => `${t.name}, designation: ${d.value}`),
      ...(t.condition ? [`${t.name}, condition: ${t.condition}`] : []),
      ...(t.tolerances ? [`${t.name}, tolerances: ${t.tolerances}`] : []),
      ...(t.processingNotes ?? []).map((n) => `${t.name}: ${n}`),
    ].map(oneLine),
  };
}

const FAMILY: Readonly<Record<Material['family'], RegExp>> = {
  aluminium: /alumin/i, 'stainless-steel': /stainless/i, steel: /(?<!stainless )\bsteel/i, titanium: /titanium/i, 'copper-alloys': /copper|brass/i, plastics: /plastic|polymer|nylon|acetal|peek|\bpom\b|\bpa ?12\b/i,
};

const NAMES = MATERIALS.map((m) => ({
  m,
  // "S235 or S355" and "3.7165 (TiAl6V4)" are two names each; the standard in "EN AW-6061 (EN 573-3)" is none.
  names: [TEXTS[m.slug]?.shortName ?? '', ...m.designations.map((d) => d.value ?? '')].flatMap((v) => v.split(/\s?[,/()]\s?|\sor\s/))
    .map((n) => n.trim()).filter((n) => n.length >= 3 && n.length <= 24 && !/^(?:EN|ISO|ASTM)\s[A-Z]?\d/.test(n)).map((n) => new RegExp(`(?<![\\p{L}\\d.])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\d])`, 'iu')),
}));

/** The materials whose grade a text names. */
export const namedMaterials = (text: string): Material[] => NAMES.filter((x) => x.names.some((re) => re.test(text))).map((x) => x.m);

const byFamily = (text: string, taken: readonly Material[]): Material[] => MATERIALS.filter((m) => !taken.includes(m) && FAMILY[m.family].test(text));

/**
 * The materials a text is about. What the title alone gives comes first and always: that is what the writer was handed.
 * Then every grade the text names, and up to MATERIALS_MAX the families it speaks of.
 */
export function materialsFor(title: string, text: string = title): Material[] {
  const named = namedMaterials(title);
  const out = [...named, ...byFamily(title, named)].slice(0, MATERIALS_MAX);
  out.push(...namedMaterials(text).filter((m) => !out.includes(m)));
  return [...out, ...byFamily(text, out).slice(0, Math.max(0, MATERIALS_MAX - out.length))];
}

type PoolRow = Row & { id: string; publisher: string; title: string; url: string; supports: string | null; status: string };
const STANDARDS = poolStandards as Record<string, { name: string; publisher: string; title: string }>;

/** Everything a text of this subject may lean on. `text`: the title, or the whole article with its markup. */
export async function sourcesFor(db: Db, title: string, text: string = title): Promise<Source[]> {
  const out = [...confirmedFacts(facts), ...materialsFor(title, text).map(materialSource).filter((s): s is Source => s !== null)];
  const pool = (await selectAll<PoolRow>(db, 'outbound_link_pool', { columns: 'id,publisher,title,url,supports,status' })).filter((p) => p.status === 'active' || p.status === 'blocked_check');
  const linked = pool.filter((p) => p.url && (text.includes(p.url) || text.includes(p.url.replace(/&/g, '&amp;')) || text.includes(`src:${p.id}`)));
  // The same ones the writer got, and what the text links to.
  const near = rankByOverlap(title, pool, (p) => `${p.title} ${p.supports ?? ''}`, POOL_MAX);
  for (const p of [...near, ...linked.filter((l) => !near.includes(l))]) {
    out.push({ id: `src:${p.id}`, name: `${p.title} (${p.publisher})`, lines: [oneLine(`${p.title} (${p.publisher})${p.supports ? `, supports: ${p.supports}` : ''}`)] });
  }
  const wanted = new Set(checkables(`${title}\n${text}`.replace(/<[^>]*>/g, ' ')).filter((f) => f.kind === 'standard').map((f) => standardOf(f.text).id));
  for (const [id, s] of Object.entries(STANDARDS)) {
    if (out.some((o) => o.id === `src:${id}`)) continue;
    if (checkables(s.name).some((f) => f.kind === 'standard' && wanted.has(standardOf(f.text).id))) out.push({ id: `standard:${id}`, name: `${s.name} (${s.publisher})`, lines: [oneLine(`${s.name}: ${s.title} (${s.publisher})`)] });
  }
  return out;
}

/** The sources as lines for a prompt. */
export const sourceText = (sources: readonly Source[]): string => sources.map((s) => `[${s.id}]\n${s.lines.join('\n')}`).join('\n\n');
