#!/usr/bin/env node
// Builds workers/ops/migrations/0006_rebuild_fix_service_slugs.sql (step fix-slugs, 14 Dec 2026).
//
//   node scripts/rebuild/build-slug-fix-migration.mjs --live          rows from the public read-only REST (GET only)
//   node scripts/rebuild/build-slug-fix-migration.mjs --rows <dir>    rows from <dir>/content_pages.json,
//                                                                     service_pages.json (articles are not read:
//                                                                     their statements are set-based)
//
// Two live service addresses were misspelt and are renamed (owner decision, 14 Dec 2026):
//   /pl/uslugi/obrobka-bluzy          -> /pl/uslugi/obrobka-blach        ("obróbka blach", sheet metal working)
//   /hu/szolgaltatasok/frccsnyomas    -> /hu/szolgaltatasok/froccsontes  ("fröccsöntés", injection moulding)
// The old addresses answer with a 301 (middleware/slugs.ts RENAMED_SERVICE_SLUGS). This migration rewrites the links
// to them inside the rows:
//   1. content_pages / service_pages JSON columns: one json_set per cell, guarded by json_extract = the old address.
//   2. articles.content (HTML): replace() of the exact attribute href="<old>" in the row's language, only in rows that
//      still contain it (instr guard), so the statement is idempotent and also catches articles published since.
//   3. gsc_monitored_urls.url (the landing pages scripts/seed-gsc-monitored-urls.ts seeded): the old full URL becomes
//      the new one, unless the new one is already listed (url is UNIQUE).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const MIGRATION = 'workers/ops/migrations/0006_rebuild_fix_service_slugs.sql';
const NOW = "(rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00')";
const PUBLIC_ORIGIN = 'https://www.micronshub.eu';
const PUBLIC_ANON_KEY = 'microns-public-anon-key'; // public constant (src/integrations/supabase/data-url.ts)

/** The renamed addresses: [language, old path, new path]. Same as middleware/slugs.ts RENAMED_SERVICE_SLUGS. */
export const RENAMES = [
  ['pl', '/pl/uslugi/obrobka-bluzy', '/pl/uslugi/obrobka-blach'],
  ['hu', '/hu/szolgaltatasok/frccsnyomas', '/hu/szolgaltatasok/froccsontes'],
];

const JSON_COLUMNS = ['sections', 'faq', 'cross_links', 'internal_links', 'capabilities', 'applications', 'materials',
  'tolerances', 'process_steps', 'lead_times', 'differentiators'];

export const sql = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);

function walkStrings(node, path, out) {
  if (typeof node === 'string') out.push([path, node]);
  else if (Array.isArray(node)) node.forEach((v, i) => walkStrings(v, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walkStrings(v, `${path}.${k}`, out);
  return out;
}
const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

/** A link value that points at an old address (with or without a trailing slash, query or hash) -> its new value. */
export function renameLink(value) {
  for (const [, from, to] of RENAMES) {
    const m = value.match(/^([^#?]*?)\/?([#?].*)?$/);
    if (m && m[1] === from) return to + (m[2] ?? '');
  }
  return null;
}

/** Statements for the content_pages / service_pages rows. Pure. */
export function planRows(tables) {
  const statements = [];
  const review = [];
  for (const [table, rows] of Object.entries(tables)) {
    for (const row of [...rows].sort((a, b) => (a.slug + a.language).localeCompare(b.slug + b.language))) {
      const where = `slug = ${sql(row.slug)} AND language = ${sql(row.language)}`;
      for (const col of JSON_COLUMNS) {
        if (row[col] === null || row[col] === undefined) continue;
        for (const [path, value] of walkStrings(parseJson(row[col]), '$', [])) {
          const next = renameLink(value);
          if (!next) continue;
          statements.push(`UPDATE ${table} SET ${col} = json_set(${col}, ${sql(path)}, ${sql(next)}), updated_at = ${NOW} WHERE ${where} AND json_extract(${col}, ${sql(path)}) = ${sql(value)};`);
          review.push(`${table}/${row.slug}/${row.language} ${col}${path.slice(1)}: ${value} -> ${next}`);
        }
      }
    }
  }
  return { statements, review };
}

/** Set-based statements for the article bodies (HTML links href="<old>"). */
export function articleStatements() {
  return RENAMES.map(([lang, from, to]) => {
    const a = `href="${from}"`;
    const b = `href="${to}"`;
    return `UPDATE articles SET content = replace(content, ${sql(a)}, ${sql(b)}), updated_at = ${NOW} WHERE language = ${sql(lang)} AND instr(content, ${sql(a)}) > 0;`;
  });
}

/** Monitored Search Console URLs: old full URL -> new, skipped when the new URL is already a row (UNIQUE url). */
export function monitoredUrlStatements(origin = PUBLIC_ORIGIN) {
  return RENAMES.map(([, from, to]) => {
    const a = sql(origin + from);
    const b = sql(origin + to);
    return `UPDATE gsc_monitored_urls SET url = ${b} WHERE url = ${a} AND NOT EXISTS (SELECT 1 FROM gsc_monitored_urls WHERE url = ${b});`;
  });
}

export function buildMigration(tables) {
  const { statements, review } = planRows(tables);
  const articles = [...articleStatements(), ...monitoredUrlStatements()];
  const head = [
    '-- 0006_rebuild_fix_service_slugs: data-only migration (no schema change; listed in scripts/phase7/schema/data-migrations.json).',
    '-- Step fix-slugs (14 Dec 2026). Generated by scripts/rebuild/build-slug-fix-migration.mjs; do not edit by hand.',
    '-- Two misspelt service addresses are renamed (the old ones answer with a 301, middleware/slugs.ts):',
    ...RENAMES.map(([, from, to]) => `--   ${from} -> ${to}`),
    '-- 1. Links inside content_pages / service_pages rows: json_set per cell, guarded by the old address.',
    '-- 2. Links inside article bodies: replace() of href="<old>" in rows of that language that still contain it.',
    '-- 3. gsc_monitored_urls: the old full URL becomes the new one, unless the new one is already listed.',
    '-- Every statement only changes the old address, so the file is safe to re-run.',
    `-- ${statements.length} row link updates, ${articles.length} set-based statements (articles, monitored URLs).`,
  ];
  return { text: [...head, ...statements, ...articles].join('\n') + '\n', review };
}

async function getAll(path) {
  const out = [];
  for (let offset = 0; ; offset += 500) {
    const res = await fetch(`${PUBLIC_ORIGIN}/rest/v1/${path}${path.includes('?') ? '&' : '?'}limit=500&offset=${offset}`, { headers: { apikey: PUBLIC_ANON_KEY } });
    if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
    const page = await res.json();
    out.push(...page);
    if (page.length < 500) return out;
  }
}

async function main(argv) {
  const i = argv.indexOf('--rows');
  let tables;
  if (i >= 0) {
    const read = (f) => JSON.parse(readFileSync(join(argv[i + 1], f), 'utf8'));
    tables = { content_pages: read('content_pages.json'), service_pages: read('service_pages.json') };
  } else if (argv.includes('--live')) {
    tables = {
      content_pages: await getAll('content_pages?select=*&order=slug,language'),
      service_pages: await getAll('service_pages?select=*&order=slug,language'),
    };
  } else {
    console.error('usage: build-slug-fix-migration.mjs --live | --rows <dir>');
    process.exit(2);
  }
  const { text, review } = buildMigration(tables);
  writeFileSync(join(ROOT, MIGRATION), text);
  console.log(review.join('\n'));
  console.log(`wrote ${MIGRATION}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
