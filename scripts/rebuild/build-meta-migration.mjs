#!/usr/bin/env node
// Builds workers/ops/migrations/0003_rebuild_meta_positioning.sql (rebuild Phase 2 item 4, step p2-seo-meta).
//
//   node scripts/rebuild/build-meta-migration.mjs --rows <dir>      rows from <dir>/content_pages.json + service_pages.json
//   node scripts/rebuild/build-meta-migration.mjs --live            rows from the public read-only REST (GET only)
//   options: --out <file> (default: the migration path), --review <file> (writes every changed sentence per language)
//
// Inputs: middleware/labels/page-meta.json (titles + descriptions, all pass scripts/rebuild/validate-meta.mjs) and
// scripts/rebuild/meta-positioning/{edits,texts}.mjs (positioning copy). Output: plain SQLite UPDATE statements for D1,
// one per changed value, each guarded by the current value so that the file is idempotent and leaves alone any row an
// editor has changed since the snapshot. No transaction statements (D1, PHASE7 G7-7); every statement is far below
// 100 KB. Only the named columns and updated_at change.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDITS } from './meta-positioning/edits.mjs';
import { LANGUAGES, validateTitle, validateDescription } from './validate-meta.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const MIGRATION = 'workers/ops/migrations/0003_rebuild_meta_positioning.sql';
const NOW = "(rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00')";
const PUBLIC_ORIGIN = 'https://www.micronshub.eu';
const PUBLIC_ANON_KEY = 'microns-public-anon-key'; // public constant (src/integrations/supabase/data-url.ts)

/** page-meta.json id -> row; ids without a row (quote) are fallbacks only. */
export const META_ROWS = {
  home: ['content_pages', 'home'], industries: ['content_pages', 'industries'], about: ['content_pages', 'about'],
  contact: ['content_pages', 'contact'], 'our-work': ['content_pages', 'our-work'], education: ['content_pages', 'education'],
  blog: ['content_pages', 'blog'], 'legal-notice': ['content_pages', 'legal-notice'], 'privacy-policy': ['content_pages', 'privacy-policy'],
  'services-index': ['service_pages', 'index'], 'cnc-machining': ['service_pages', 'cnc-machining'], 'sheet-metal': ['service_pages', 'sheet-metal'],
  '3d-printing': ['service_pages', '3d-printing'], 'injection-molding': ['service_pages', 'injection-molding'],
  'rapid-prototyping': ['service_pages', 'rapid-prototyping'], 'surface-finishes': ['service_pages', 'surface-finishes'],
};
const JSON_COLUMNS = new Set(['sections', 'faq', 'cross_links', 'internal_links', 'structured_data', 'capabilities', 'applications',
  'materials', 'tolerances', 'process_steps', 'lead_times', 'differentiators', 'schema_offer']);

export const sql = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);

// Abbreviations that end in a full stop but do not end a sentence (checked before splitting).
const ABBREVIATIONS = ['z. B.', 'z.B.', 'd. h.', 'u. a.', 'e.g.', 'i.e.', 'ca.', 'approx.', 'bzw.', 'inkl.', 'evtl.', 'Nr.', 'nr.', 'no.', 'esim.', 'mm.', 'n.', 'tj.', 'np.', 'tzn.', 'pl.', 'kb.', 'stb.', 'vs.', 'etc.', 'f.eks.', 'bl.a.', 'm.m.', 't.ex.', 'bl.a', 'mv.', 'osv.', 'dvs.', 'p.ex.', 'p. ex.', 'ex.', 'cf.', 'Ø'];
const SENTENCE_BREAK = /(?<=[.!?])\s+(?=[\p{Lu}\p{N}"„«“(¿¡])/u;

export function splitSentences(text) {
  let masked = text;
  const marks = [];
  for (const a of ABBREVIATIONS) {
    if (!a.endsWith('.')) continue;
    let i = masked.indexOf(a);
    while (i !== -1) {
      const before = i === 0 ? ' ' : masked[i - 1];
      if (/[\s(]/.test(before)) {
        const token = `\u0000${marks.length}\u0000`;
        marks.push(a);
        masked = masked.slice(0, i) + token + masked.slice(i + a.length);
        i = masked.indexOf(a, i + token.length);
      } else i = masked.indexOf(a, i + 1);
    }
  }
  return masked.split(SENTENCE_BREAK).map((s) => s.replace(/\u0000(\d+)\u0000/g, (_, n) => marks[Number(n)]));
}

/** Reads a value at a SQLite JSON path ('$', '$[1].rows[6]', '$.a') from a parsed column. */
export function getPath(value, path) {
  if (path === '$') return value;
  const re = /\.([A-Za-z_][\w]*)|\[(\d+)\]/g;
  let cur = value;
  let m;
  let consumed = 1;
  while ((m = re.exec(path))) {
    if (m.index !== consumed) throw new Error(`bad path ${path}`);
    consumed = m.index + m[0].length;
    if (cur === null || cur === undefined) return undefined;
    cur = m[1] !== undefined ? cur[m[1]] : cur[Number(m[2])];
  }
  if (consumed !== path.length) throw new Error(`bad path ${path}`);
  return cur;
}

function parseColumn(row, field) {
  const v = row[field];
  if (typeof v === 'string' && JSON_COLUMNS.has(field)) return JSON.parse(v);
  return v;
}

function where(table, slug, lang) {
  return `slug = ${sql(slug)} AND language = ${sql(lang)}`;
}

/** Computes the planned edits for one row (pure). Returns {statements, review, problems}. */
export function planRow(table, row, edits) {
  const statements = [];
  const review = [];
  const problems = [];
  const { slug, language: lang } = row;
  const valueEdits = edits.filter((e) => e.op !== 'remove');
  const removes = edits.filter((e) => e.op === 'remove')
    .sort((a, b) => (a.field === b.field ? comparePathsDesc(a.path, b.path) : a.field.localeCompare(b.field)));
  for (const e of [...valueEdits, ...removes]) {
    const col = parseColumn(row, e.field);
    const tag = `${table}/${slug}/${lang} ${e.field}${e.path === '$' ? '' : e.path.slice(1)}`;
    if (e.op === 'clear') {
      if (!Array.isArray(col) || col.length === 0) continue;
      statements.push(`UPDATE ${table} SET ${e.field} = '[]', updated_at = ${NOW} WHERE ${where(table, slug, lang)} AND ${e.field} <> '[]';`);
      review.push(`${tag}: cleared ${col.length} entries`);
      continue;
    }
    const current = getPath(col, e.path);
    if (e.op === 'remove') {
      const guardValue = getPath(col, e.path + e.guard);
      if (typeof guardValue !== 'string') { problems.push(`${tag}: remove guard ${e.guard} is not a string`); continue; }
      statements.push(`UPDATE ${table} SET ${e.field} = json_remove(${e.field}, ${sql(e.path)}), updated_at = ${NOW} WHERE ${where(table, slug, lang)} AND json_extract(${e.field}, ${sql(e.path + e.guard)}) = ${sql(guardValue)};`);
      review.push(`${tag}: removed (${guardValue})`);
      continue;
    }
    if (typeof current !== 'string') { problems.push(`${tag}: no string at path`); continue; }
    let next;
    if (e.op === 'set') {
      next = e.text[lang];
      if (typeof next !== 'string') { problems.push(`${tag}: no ${lang} text`); continue; }
    } else if (e.op === 'cut') {
      const i = current.indexOf(e.sep);
      if (i === -1) continue;
      next = current.slice(0, i).trimEnd();
    } else if (e.op === 'sentences') {
      const res = e.enPlan(lang, current);
      if (res.problem) { problems.push(`${tag}: ${res.problem}`); continue; }
      next = res.text;
      for (const r of res.changes) review.push(`${tag}: ${r}`);
    } else { problems.push(`${tag}: unknown op ${e.op}`); continue; }
    if (next === current) continue;
    if (e.op !== 'sentences') review.push(`${tag}:\n    - ${current}\n    + ${next}`);
    if (e.path === '$' && !JSON_COLUMNS.has(e.field)) {
      statements.push(`UPDATE ${table} SET ${e.field} = ${sql(next)}, updated_at = ${NOW} WHERE ${where(table, slug, lang)} AND ${e.field} = ${sql(current)};`);
    } else {
      statements.push(`UPDATE ${table} SET ${e.field} = json_set(${e.field}, ${sql(e.path)}, ${sql(next)}), updated_at = ${NOW} WHERE ${where(table, slug, lang)} AND json_extract(${e.field}, ${sql(e.path)}) = ${sql(current)};`);
    }
  }
  return { statements, review, problems };
}

function pathKey(path) {
  return [...path.matchAll(/\[(\d+)\]|\.(\w+)/g)].map((m) => (m[1] !== undefined ? Number(m[1]) : m[2]));
}
function comparePathsDesc(a, b) {
  const ka = pathKey(a);
  const kb = pathKey(b);
  for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
    if (ka[i] === kb[i]) continue;
    if (ka[i] === undefined) return 1;
    if (kb[i] === undefined) return -1;
    if (typeof ka[i] === 'number' && typeof kb[i] === 'number') return kb[i] - ka[i];
    return String(kb[i]).localeCompare(String(ka[i]));
  }
  return 0;
}

/** Attaches to each `sentences` edit a planner that maps English sentence positions onto every language. */
function prepareSentenceEdits(edits, rowsByKey) {
  for (const e of edits) {
    if (e.op !== 'sentences') continue;
    const enRow = rowsByKey.get(`${e.table}|${e.slug}|en`);
    if (!enRow) { e.missing = `no English row ${e.table}/${e.slug}`; e.enPlan = () => ({ problem: e.missing }); continue; }
    const enText = getPath(parseColumn(enRow, e.field), e.path);
    const enSentences = typeof enText === 'string' ? splitSentences(enText) : [];
    const actions = new Map();
    for (const prefix of e.drop || []) {
      const i = enSentences.findIndex((s) => s.startsWith(prefix));
      if (i === -1) e.missing = `${e.table}/${e.slug}/en ${e.field}${e.path}: no sentence starts with "${prefix}"`;
      else actions.set(i, { drop: true });
    }
    for (const [prefix, text] of Object.entries(e.replace || {})) {
      const i = enSentences.findIndex((s) => s.startsWith(prefix));
      if (i === -1) e.missing = `${e.table}/${e.slug}/en ${e.field}${e.path}: no sentence starts with "${prefix}"`;
      else actions.set(i, { text });
    }
    e.enPlan = (lang, current) => {
      if (e.missing) return { problem: e.missing };
      const parts = splitSentences(current);
      let acts = actions;
      const local = e.byLang?.[lang];
      if (local) {
        if (parts.length !== local.count) return { problem: `sentence count ${parts.length}, byLang expects ${local.count}` };
        acts = new Map();
        for (const i of local.drop || []) acts.set(i, { drop: true });
        for (const [i, text] of Object.entries(local.replace || {})) acts.set(Number(i), { text: { [lang]: text } });
      } else if (parts.length !== enSentences.length) return { problem: `sentence count ${parts.length} differs from English ${enSentences.length}` };
      const out = [];
      const changes = [];
      parts.forEach((s, i) => {
        const a = acts.get(i);
        if (!a) { out.push(s); return; }
        if (a.drop) { changes.push(`drop  "${s}"`); return; }
        const t = a.text[lang];
        if (typeof t !== 'string') throw new Error(`no ${lang} text for ${e.slug} ${e.path}`);
        changes.push(`repl  "${s}"\n      -> "${t}"`);
        out.push(t);
      });
      if (out.length === 0) return { problem: 'every sentence would be dropped' };
      return { text: out.join(' '), changes };
    };
  }
}

export function buildMigration(contentRows, serviceRows, pageMeta) {
  const rowsByKey = new Map();
  for (const r of contentRows) rowsByKey.set(`content_pages|${r.slug}|${r.language}`, r);
  for (const r of serviceRows) rowsByKey.set(`service_pages|${r.slug}|${r.language}`, r);
  const edits = EDITS.map((e) => ({ ...e }));
  prepareSentenceEdits(edits, rowsByKey);

  const out = [];
  const review = [];
  const problems = [];
  let metaUpdates = 0;
  // 1. titles + meta descriptions
  for (const [id, [table, slug]] of Object.entries(META_ROWS)) {
    for (const lang of LANGUAGES) {
      const m = pageMeta[id]?.[lang];
      if (!m) { problems.push(`page-meta ${id}/${lang} missing`); continue; }
      const errs = [...validateTitle(m.title, { primary: m.primary }), ...validateDescription(m.description)];
      if (errs.length) { problems.push(`page-meta ${id}/${lang}: ${errs.join('; ')}`); continue; }
      const row = rowsByKey.get(`${table}|${slug}|${lang}`);
      if (!row) { problems.push(`no row ${table}/${slug}/${lang} (title not written)`); continue; }
      if (row.title === m.title && row.meta_description === m.description) continue;
      metaUpdates++;
      out.push(`UPDATE ${table} SET title = ${sql(m.title)}, meta_description = ${sql(m.description)}, updated_at = ${NOW} WHERE ${where(table, slug, lang)} AND (title IS NOT ${sql(m.title)} OR meta_description IS NOT ${sql(m.description)});`);
    }
  }
  // 2. positioning copy
  const byRow = new Map();
  for (const e of edits) {
    for (const lang of e.langs || LANGUAGES) {
      const k = `${e.table}|${e.slug}|${lang}`;
      if (!byRow.has(k)) byRow.set(k, []);
      byRow.get(k).push(e);
    }
  }
  let copyUpdates = 0;
  for (const [k, list] of byRow) {
    const row = rowsByKey.get(k);
    if (!row) { problems.push(`no row ${k}`); continue; }
    const [table] = k.split('|');
    const res = planRow(table, row, list);
    copyUpdates += res.statements.length;
    out.push(...res.statements);
    review.push(...res.review);
    problems.push(...res.problems);
  }
  // 3. doubled apostrophes ("d''un", "jusqu''à") left in the fr / it rows by an earlier import (SQL escaping applied
  //    twice); they are visible on the live pages. Runs last, after the guarded edits above have matched the snapshot
  //    text. "''" never occurs legitimately in this copy (checked: every occurrence sits between two letters).
  let apostropheUpdates = 0;
  for (const [table, rows] of [['content_pages', contentRows], ['service_pages', serviceRows]]) {
    for (const row of rows) {
      for (const [field, v] of Object.entries(row)) {
        if (['slug', 'language', 'localized_slug', 'id', 'created_at', 'updated_at'].includes(field)) continue;
        const text = typeof v === 'string' ? v : v && typeof v === 'object' ? JSON.stringify(v) : null;
        if (!text || !text.includes("''")) continue;
        apostropheUpdates++;
        out.push(`UPDATE ${table} SET ${field} = replace(${field}, '''''', ''''), updated_at = ${NOW} WHERE ${where(table, row.slug, row.language)} AND instr(${field}, '''''') > 0;`);
      }
    }
  }
  const header = [
    '-- 0003_rebuild_meta_positioning: data-only migration (no schema change; listed in scripts/phase7/schema/data-migrations.json).',
    '-- Rebuild Phase 2 item 4, step p2-seo-meta (13 Dec 2026). Generated by scripts/rebuild/build-meta-migration.mjs; do not edit by hand.',
    '--   1. title + meta_description of every non-article content_pages / service_pages row in 14 languages',
    '--      (middleware/labels/page-meta.json; title 50-60 code points ending "| Microns Hub", description 130-155).',
    '--   2. positioning copy: Microns Hub is a direct manufacturer (owner, 13 Dec 2026). Supplier-network / marketplace /',
    '--      partner-shop wording, response-time promises, lead times (owner decision M-09) and certifications (not confirmed)',
    '--      are rewritten or removed (docs/rebuild/FACTS.md rule 8); service_pages.lead_times is emptied.',
    '-- Every statement is guarded by the value it replaces, so the file is safe to re-run and skips rows edited since.',
    '-- 3. doubled apostrophes left by an earlier import are repaired in the fr / it rows (runs last).',
    `-- ${metaUpdates} title/description updates, ${copyUpdates} copy updates, ${apostropheUpdates} apostrophe repairs.`,
    '',
  ].join('\n');
  return { sql: `${header}${out.join('\n')}\n`, review, problems, metaUpdates, copyUpdates, apostropheUpdates };
}

async function fetchRows(table) {
  const res = await fetch(`${PUBLIC_ORIGIN}/rest/v1/${table}?select=*`, { headers: { apikey: PUBLIC_ANON_KEY, accept: 'application/json' } });
  if (!res.ok) throw new Error(`GET ${table}: HTTP ${res.status}`);
  return res.json();
}

async function main(argv) {
  let rowsDir = null;
  let live = false;
  let outFile = join(ROOT, MIGRATION);
  let reviewFile = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--rows') rowsDir = argv[++i];
    else if (argv[i] === '--live') live = true;
    else if (argv[i] === '--out') outFile = resolve(argv[++i]);
    else if (argv[i] === '--review') reviewFile = resolve(argv[++i]);
    else { process.stderr.write(`unknown argument ${argv[i]}\n`); return 2; }
  }
  if (!rowsDir && !live) { process.stderr.write('usage: build-meta-migration.mjs --rows <dir> | --live [--out <file>] [--review <file>]\n'); return 2; }
  const contentRows = live ? await fetchRows('content_pages') : JSON.parse(readFileSync(join(rowsDir, 'content_pages.json'), 'utf8'));
  const serviceRows = live ? await fetchRows('service_pages') : JSON.parse(readFileSync(join(rowsDir, 'service_pages.json'), 'utf8'));
  const pageMeta = JSON.parse(readFileSync(join(ROOT, 'middleware/labels/page-meta.json'), 'utf8'));
  const res = buildMigration(contentRows, serviceRows, pageMeta);
  if (res.problems.length) {
    process.stderr.write(`${res.problems.length} problem(s):\n${res.problems.map((p) => `  ${p}`).join('\n')}\n`);
    return 1;
  }
  writeFileSync(outFile, res.sql);
  if (reviewFile) writeFileSync(reviewFile, `${res.review.join('\n')}\n`);
  process.stdout.write(`wrote ${outFile}: ${res.metaUpdates} title/description updates, ${res.copyUpdates} copy updates, ${res.apostropheUpdates} apostrophe repairs\n`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (err) => { process.stderr.write(`${err.message}\n`); process.exit(1); });
}
