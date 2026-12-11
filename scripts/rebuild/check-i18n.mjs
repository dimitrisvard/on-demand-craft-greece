#!/usr/bin/env node
// Rebuild rule 9: every translation key used in src/ must exist in every locale.
// Usage: node scripts/rebuild/check-i18n.mjs [--strict]
// Without --strict it fails only on keys missing from English (the fallback language) and
// reports the per-locale gaps; with --strict any gap fails. Keys passed with a default
// value, t('key', 'Default'), are still checked: the default only hides the gap at runtime.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const SRC = join(ROOT, 'src');
const LOCALES = join(SRC, 'locales');
const strict = process.argv.includes('--strict');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== 'locales') walk(p, out); }
    else if (['.ts', '.tsx'].includes(extname(p))) out.push(p);
  }
  return out;
}

const KEY = /\bt\(\s*['"]([a-zA-Z0-9_]+)['"]/g; // literal, flat keys only (the site uses flat keys)
const used = new Map();
for (const file of walk(SRC)) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(KEY)) {
    if (!used.has(m[1])) used.set(m[1], file.slice(ROOT.length));
  }
}

const langs = readdirSync(LOCALES).filter((l) => statSync(join(LOCALES, l)).isDirectory()).sort();
const dict = Object.fromEntries(langs.map((l) => [l, JSON.parse(readFileSync(join(LOCALES, l, 'translation.json'), 'utf8'))]));

let failed = false;
const missingEn = [...used.keys()].filter((k) => !(k in dict.en)).sort();
if (missingEn.length) {
  failed = true;
  console.log(`Missing in en (${missingEn.length}):`);
  for (const k of missingEn) console.log(`  ${k}  (${used.get(k)})`);
}
for (const l of langs) {
  if (l === 'en') continue;
  const gaps = [...used.keys()].filter((k) => k in dict.en && !(k in dict[l]));
  if (gaps.length) {
    console.log(`${l}: ${gaps.length} key(s) fall back to English`);
    if (strict) failed = true;
  }
}
console.log(`${used.size} keys used in src/, ${langs.length} locales checked.`);
process.exit(failed ? 1 : 0);
