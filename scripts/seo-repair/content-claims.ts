// Aligns the unconfirmed-claim filter of the translated content and service pages with English (SEO work order
// 2026-12-15, rule 2 and Phase 6.1). The renderers drop every sentence that matches a claim pattern, but the
// patterns read each language's own words, and translations keep sentences English drops ("sponsorship",
// "highest-volume segment", "material certificates on request", "same working day" ...). This script reads the live
// rows and, wherever a translated text has exactly as many sentences as its English text, removes the sentences
// at the positions English drops. Texts whose sentence counts differ are listed in the report for a manual decision.
// It also applies the description overrides below (education pages without the unconfirmed educational pricing).
//
// Output: one UPDATE per changed row, guarded by the row's current updated_at (exact, and a second run changes
// nothing), the previous values of every changed row as JSON (for a restore), and a Markdown report.
//   <runner> scripts/seo-repair/content-claims.ts <migration.sql> <before.json> <report.md>
import { writeFileSync } from 'node:fs';
import { splitSentences, stripUnconfirmed } from '../../middleware/labels/claimFilter';
import { stripContentClaims } from '../../middleware/labels/contentPageLabels';

const BASE = 'https://www.micronshub.eu/rest/v1';
const HEADERS = { apikey: 'microns-public-anon-key' };
/** Content rows whose text the renderers print (home prints only its title, contact only fixed labels, blog none). */
const RENDERED_CONTENT = new Set(['about', 'our-work', 'industries', 'education']);
const [migrationPath, beforePath, reportPath] = process.argv.slice(2);
if (!migrationPath || !beforePath || !reportPath) throw new Error('usage: content-claims.ts <migration.sql> <before.json> <report.md>');

/** Head descriptions written by hand (130 to 160 characters, confirmed facts only). */
const DESCRIPTION_OVERRIDES: Record<string, Record<string, string>> = {
  education: {
    en: 'Custom parts for universities, Formula Student teams, robotics clubs and labs: CNC machined, laser cut or 3D printed in Heraklion, with no minimum order.',
    de: 'Teile nach Maß für Hochschulen, Formula-Student-Teams, Robotik-Clubs und Labore: gefräst, lasergeschnitten oder 3D-gedruckt in Heraklion, ohne Mindestmenge.',
    fr: 'Pièces sur mesure pour universités, équipes Formula Student, clubs de robotique et laboratoires : usinées, découpées laser ou imprimées 3D à Héraklion.',
    es: 'Piezas a medida para universidades, equipos Formula Student, clubes de robótica y laboratorios: mecanizadas, cortadas por láser o impresas en 3D en Heraklion.',
    it: 'Parti su misura per università, team Formula Student, club di robotica e laboratori: lavorate CNC, tagliate laser o stampate 3D a Heraklion, senza minimo.',
    nl: 'Onderdelen op maat voor universiteiten, Formula Student-teams, roboticaclubs en labs: CNC-gefreesd, lasergesneden of 3D-geprint in Heraklion, zonder minimum.',
    pl: 'Części na zamówienie dla uczelni, zespołów Formula Student, kół robotyki i laboratoriów: obróbka CNC, cięcie laserem lub druk 3D w Heraklionie, bez minimum.',
    pt: 'Peças por medida para universidades, equipas Formula Student, clubes de robótica e laboratórios: maquinadas, cortadas a laser ou impressas em 3D em Heraklion.',
    sv: 'Specialdetaljer för universitet, Formula Student-lag, robotklubbar och labb: CNC-bearbetade, laserskurna eller 3D-printade i Heraklion, utan minsta order.',
    da: 'Specialdele til universiteter, Formula Student-hold, robotklubber og laboratorier: CNC-bearbejdet, laserskåret eller 3D-printet i Heraklion, uden minimum.',
    fi: 'Mittatilausosat yliopistoille, Formula Student -tiimeille, robotiikkakerhoille ja laboratorioille: CNC-koneistus, laserleikkaus tai 3D-tulostus Heraklionissa.',
    nb: 'Spesialdeler for universiteter, Formula Student-lag, robotklubber og laboratorier: CNC-bearbeidet, laserskåret eller 3D-printet i Heraklion, uten minimum.',
    hu: 'Egyedi alkatrészek egyetemeknek, Formula Student csapatoknak, robotikai kluboknak és laboroknak: CNC-megmunkálás, lézervágás vagy 3D-nyomtatás Heraklionban.',
    cs: 'Díly na zakázku pro univerzity, týmy Formula Student, robotické kluby a laboratoře: CNC obrábění, řezání laserem nebo 3D tisk v Heraklionu, bez minima.',
  },
};

/** Translated FAQs written as a different set of questions (not item by item from English): never aligned by
 *  position. The renderer's own filter still judges each of their answers. */
const FAQ_NOT_PARALLEL = new Set(['nb/education', 'hu/education', 'cs/education']);

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Table = 'content_pages' | 'service_pages';
interface Slot { get: (r: Json) => string; set: (r: Json, v: string) => void; label: string;
  /** True when English renders nothing of this text at all (its FAQ item is dropped), whatever its sentences. */
  goneInEnglish?: (master: Json) => boolean }

/** Every sentence-bearing text of a row, addressed so it can be read and written back. */
function slots(table: Table, r: Json): Slot[] {
  const out: Slot[] = [];
  const field = (name: string) => out.push({ label: name, get: (x) => x[name] ?? '', set: (x, v) => { x[name] = v; } });
  const inArray = (name: string, keys: string[]) => (r[name] ?? []).forEach((_: Json, i: number) => keys.forEach((k) => out.push({
    label: `${name}[${i}].${k}`, get: (x) => x[name]?.[i]?.[k] ?? '', set: (x, v) => { x[name][i][k] = v; },
  })));
  field('lead_paragraph');
  field('tagline');
  if (table === 'content_pages') {
    (r.sections ?? []).forEach((s: Json, si: number) => {
      out.push({ label: `sections[${si}].intro`, get: (x) => x.sections?.[si]?.intro ?? '', set: (x, v) => { x.sections[si].intro = v; } });
      (s.paragraphs ?? []).forEach((_: Json, pi: number) => out.push({
        label: `sections[${si}].paragraphs[${pi}]`, get: (x) => x.sections?.[si]?.paragraphs?.[pi] ?? '', set: (x, v) => { x.sections[si].paragraphs[pi] = v; },
      }));
      (s.items ?? []).forEach((_: Json, ii: number) => out.push({
        label: `sections[${si}].items[${ii}].description`, get: (x) => x.sections?.[si]?.items?.[ii]?.description ?? '', set: (x, v) => { x.sections[si].items[ii].description = v; },
      }));
    });
    // Content page FAQs store { q, a } (older rows { question, answer }).
    (r.faq ?? []).forEach((f: Json, i: number) => {
      const k = f && 'a' in f ? 'a' : 'answer';
      // The renderer drops a whole item when its question carries a claim or less than 20 characters of the
      // answer are left: the translation's answer is then cleared, so the item disappears there too.
      out.push({ label: `faq[${i}].${k}`, get: (x) => x.faq?.[i]?.[k] ?? '', set: (x, v) => { x.faq[i][k] = v; },
        goneInEnglish: (m) => {
          const item = m.faq?.[i] ?? {};
          const q = String(item.q ?? item.question ?? '').trim();
          return stripContentClaims(q) !== q || stripContentClaims(String(item.a ?? item.answer ?? '')).length < 20;
        } });
    });
  } else {
    inArray('capabilities', ['detail']);
    inArray('materials', ['properties', 'uses']);
    inArray('tolerances', ['notes']);
    inArray('applications', ['description']);
    inArray('faq', ['answer']);
  }
  return out;
}

const JSON_COLUMNS: Record<Table, string[]> = {
  content_pages: ['sections', 'faq'],
  service_pages: ['capabilities', 'materials', 'tolerances', 'applications', 'faq'],
};
const TEXT_COLUMNS = ['lead_paragraph', 'tagline', 'meta_description'];

const sql = (v: string) => `'${v.replace(/'/g, "''")}'`;
const NOW = "rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'";

async function load(table: Table): Promise<Json[]> {
  const res = await fetch(`${BASE}/${table}?select=*`, { headers: HEADERS });
  if (!res.ok) throw new Error(`${table}: HTTP ${res.status}`);
  return res.json();
}

const updates: string[] = [];
const before: Json[] = [];
const report: string[] = [];
let dropped = 0;

for (const table of ['content_pages', 'service_pages'] as Table[]) {
  const strip = table === 'content_pages' ? stripContentClaims : stripUnconfirmed;
  const rows = await load(table);
  const en = new Map(rows.filter((r) => r.language === 'en').map((r) => [r.slug, r]));
  for (const row of rows) {
    if (row.language === 'en' || (table === 'content_pages' && !RENDERED_CONTENT.has(row.slug))) continue;
    const master = en.get(row.slug);
    if (!master) continue;
    const next = structuredClone(row);
    const a = slots(table, master);
    const b = slots(table, next);
    if (a.length !== b.length) { report.push(`- ${table} ${row.language}/${row.slug}: shape differs from English (${b.length} texts against ${a.length}); not aligned`); continue; }
    let changed = false;
    a.forEach((slot, i) => {
      if (slot.label.startsWith('faq[') && FAQ_NOT_PARALLEL.has(`${row.language}/${row.slug}`)) return;
      if (slot.goneInEnglish?.(master)) {
        const mine = b[i].get(next);
        if (!mine) return;
        dropped += splitSentences(mine).length;
        b[i].set(next, '');
        changed = true;
        return;
      }
      const enSentences = splitSentences(slot.get(master));
      const dropAt = enSentences.map((s) => !strip(s));
      if (!dropAt.some(Boolean)) return;
      const mine = splitSentences(b[i].get(next));
      // Already aligned by an earlier run: as many sentences as English keeps.
      if (mine.length === dropAt.filter((d) => !d).length && mine.length < enSentences.length) return;
      if (mine.length !== enSentences.length && dropAt.every(Boolean)) {
        // English loses the whole text: so does the translation, whatever its sentence count.
        dropped += mine.length;
        b[i].set(next, '');
        changed = true;
        return;
      }
      if (mine.length !== enSentences.length) {
        report.push(`- ${table} ${row.language}/${row.slug} ${slot.label}: ${mine.length} sentences against ${enSentences.length} in English; English drops: ${enSentences.filter((_, k) => dropAt[k]).map((s) => `“${s.slice(0, 80)}”`).join(', ')}`);
        return;
      }
      const kept = mine.filter((_, k) => !dropAt[k]);
      if (kept.length === mine.length) return;
      dropped += mine.length - kept.length;
      b[i].set(next, kept.join(' '));
      changed = true;
    });
    const desc = DESCRIPTION_OVERRIDES[row.slug]?.[row.language];
    if (table === 'content_pages' && desc && desc !== row.meta_description) { next.meta_description = desc; changed = true; }
    if (!changed) continue;
    before.push({ table, id: row.id, language: row.language, slug: row.slug, updated_at: row.updated_at,
      ...Object.fromEntries([...TEXT_COLUMNS, ...JSON_COLUMNS[table]].map((c) => [c, row[c]])) });
    const sets = [
      ...TEXT_COLUMNS.filter((c) => next[c] !== row[c]).map((c) => `"${c}" = ${sql(next[c] ?? '')}`),
      ...JSON_COLUMNS[table].filter((c) => JSON.stringify(next[c]) !== JSON.stringify(row[c])).map((c) => `"${c}" = ${sql(JSON.stringify(next[c]))}`),
    ];
    updates.push(`UPDATE "${table}" SET ${sets.join(', ')}, "updated_at" = ${NOW}\nWHERE "id" = ${sql(row.id)} AND "updated_at" = ${sql(row.updated_at)};\n`);
  }
  // English rows: only the description overrides (their claim sentences are dropped by the filter itself).
  if (table === 'content_pages') for (const row of rows.filter((r) => r.language === 'en')) {
    const desc = DESCRIPTION_OVERRIDES[row.slug]?.en;
    if (!desc || desc === row.meta_description) continue;
    before.push({ table, id: row.id, language: 'en', slug: row.slug, updated_at: row.updated_at, meta_description: row.meta_description });
    updates.push(`UPDATE "${table}" SET "meta_description" = ${sql(desc)}, "updated_at" = ${NOW}\nWHERE "id" = ${sql(row.id)} AND "updated_at" = ${sql(row.updated_at)};\n`);
  }
}

const header = [
  '-- SEO work order (15 Dec 2026), rule 2 and Phase 6.1: data only, generated by scripts/seo-repair/content-claims.ts.',
  '-- Translated content and service pages lose the sentences their English text loses to the unconfirmed-claim filter',
  '-- (sentence by sentence where the counts match), and the education pages get descriptions without the unconfirmed',
  '-- educational pricing. Each UPDATE is guarded by the row\'s previous updated_at, so running it again changes nothing.',
  '-- Previous values: docs/seo-audit-2026-12-15/content-claims-before.json.',
  '',
];
writeFileSync(migrationPath, `${header.join('\n')}\n${updates.join('\n')}`);
writeFileSync(beforePath, `${JSON.stringify(before, null, 1)}\n`);
writeFileSync(reportPath, `# Content and service pages: claim alignment\n\nRows changed: ${updates.length}. Sentences removed from translations: ${dropped}.\n\nTexts not aligned (sentence counts differ), for a manual decision:\n\n${report.join('\n') || '- none'}\n`);
console.log({ rows: updates.length, dropped, unaligned: report.length });
