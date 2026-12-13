#!/usr/bin/env node
// Rebuild Phase 2 item 4: rules for document titles and meta descriptions of every non-article page.
//
//   title        50 to 60 characters, starts with the page's primary term, ends with the brand ("| Microns Hub"),
//                the brand appears once and is not the start.
//   description  130 to 155 characters, one or more complete sentences: starts with a capital letter or a digit,
//                ends with ".", "!" or "?", no ellipsis ("..." or "…"), no doubled spaces, no trailing separator.
//
// Characters are counted as Unicode code points ([...s].length), so "Ε.Ε.", "ő" or "ø" count as one each.
//
// Usage:
//   node scripts/rebuild/validate-meta.mjs                 checks middleware/labels/page-meta.json (all pages, 14 languages)
//   node scripts/rebuild/validate-meta.mjs rows.json ...   checks exported rows ([{slug, language, title, meta_description}])
// Exit code 1 when anything fails.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const BRAND = 'Microns Hub';
export const BRAND_SUFFIX = ` | ${BRAND}`;
export const TITLE_MIN = 50;
export const TITLE_MAX = 60;
export const DESC_MIN = 130;
export const DESC_MAX = 155;

/** Length in Unicode code points. */
export function cpLength(s) {
  return [...s].length;
}

/**
 * @param {string} title
 * @param {{ primary?: string }} [opts] primary: the page's primary term; the title must start with it.
 * @returns {string[]} problems, empty when the title passes
 */
export function validateTitle(title, opts = {}) {
  const problems = [];
  if (typeof title !== 'string' || !title) return ['title is empty'];
  const n = cpLength(title);
  if (n < TITLE_MIN || n > TITLE_MAX) problems.push(`title has ${n} characters (needs ${TITLE_MIN}-${TITLE_MAX})`);
  if (!title.endsWith(BRAND_SUFFIX)) problems.push(`title must end with "${BRAND_SUFFIX}"`);
  if (title.split(BRAND).length - 1 !== 1) problems.push('brand must appear exactly once');
  if (title.startsWith(BRAND)) problems.push('title must not start with the brand');
  if (title !== title.trim() || /\s{2,}/.test(title)) problems.push('title has stray whitespace');
  if (/\.\.\.|…/.test(title)) problems.push('title contains an ellipsis');
  if (opts.primary !== undefined) {
    if (!opts.primary) problems.push('primary term is empty');
    else if (!title.startsWith(opts.primary)) problems.push(`title must start with its primary term "${opts.primary}"`);
  }
  return problems;
}

/**
 * @param {string} description
 * @returns {string[]} problems, empty when the description passes
 */
export function validateDescription(description) {
  const problems = [];
  if (typeof description !== 'string' || !description) return ['description is empty'];
  const n = cpLength(description);
  if (n < DESC_MIN || n > DESC_MAX) problems.push(`description has ${n} characters (needs ${DESC_MIN}-${DESC_MAX})`);
  if (/\.\.\.|…/.test(description)) problems.push('description contains an ellipsis (truncated?)');
  if (description !== description.trim() || /\s{2,}/.test(description)) problems.push('description has stray whitespace');
  if (!/^[\p{Lu}\p{N}]/u.test(description)) problems.push('description must start with a capital letter or a digit');
  if (!/[.!?]$/.test(description)) problems.push('description must end with a full stop, "!" or "?" (complete sentence)');
  if (/[,;:\-–—|]\s*[.!?]?$/.test(description.replace(/[.!?]$/, '')) ) problems.push('description ends with a separator');
  return problems;
}

/**
 * Validates the shared table: { [pageId]: { [lang]: { primary, title, description } } }.
 * @returns {{ id: string, lang: string, problems: string[] }[]} failures
 */
export function validatePageMetaTable(table, languages) {
  const failures = [];
  for (const [id, byLang] of Object.entries(table)) {
    if (id.startsWith('$')) continue;
    for (const lang of languages) {
      const entry = byLang[lang];
      if (!entry) { failures.push({ id, lang, problems: ['missing'] }); continue; }
      const problems = [...validateTitle(entry.title, { primary: entry.primary }), ...validateDescription(entry.description)];
      if (problems.length) failures.push({ id, lang, problems });
    }
  }
  return failures;
}

/** Validates exported rows ({slug, language, title, meta_description}); no primary term check (not stored). */
export function validateRows(rows) {
  const failures = [];
  for (const r of rows) {
    const problems = [...validateTitle(r.title), ...validateDescription(r.meta_description)];
    if (problems.length) failures.push({ id: r.slug, lang: r.language, problems });
  }
  return failures;
}

export const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'];

function main(argv) {
  let failures;
  let total;
  if (argv.length === 0) {
    const file = fileURLToPath(new URL('../../middleware/labels/page-meta.json', import.meta.url));
    const table = JSON.parse(readFileSync(file, 'utf8'));
    failures = validatePageMetaTable(table, LANGUAGES);
    total = Object.keys(table).filter((k) => !k.startsWith('$')).length * LANGUAGES.length;
  } else {
    const rows = argv.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')));
    failures = validateRows(rows);
    total = rows.length;
  }
  for (const f of failures) console.log(`FAIL ${f.id} [${f.lang}]: ${f.problems.join('; ')}`);
  console.log(`${total - failures.length}/${total} pass`);
  return failures.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
