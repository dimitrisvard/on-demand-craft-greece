#!/usr/bin/env node
// Validator and list generator for the material page language files (middleware/data/materials-i18n/<lang>.json).
//
//   node scripts/rebuild/materials-i18n.mjs           validate every language file against en.json
//   node scripts/rebuild/materials-i18n.mjs --write   validate, then regenerate the three lists of languages that
//                                                     have material pages (router list, text registry, sitemap copy)
//
// A language file is either absent or complete: a file that misses a key of en.json, has a list of another
// length, an empty string, a head title outside 50 to 60 characters or a meta description outside 130 to 155
// fails. Format and translation rules: docs/rebuild/notes/i18n-materials-infra.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const I18N_DIR = path.join(ROOT, 'middleware/data/materials-i18n');
// Site language order (middleware/types.ts LANGUAGES).
export const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'];
export const TITLE_RANGE = [50, 60];
export const DESCRIPTION_RANGE = [130, 155];
const BRAND_SUFFIX = ' | Microns Hub';
// A translated sentence of this length that equals the English one is an untranslated copy.
const COPY_MIN_LENGTH = 30;

const kind = (v) => (Array.isArray(v) ? 'list' : v === null ? 'null' : typeof v);
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
/** Numbers of a text with the decimal comma read as a point: "±0,05 mm" and "±0.05 mm" give the same set. */
export const numbersOf = (s) => [...new Set([...s.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/,/g, '.')))].sort();

/**
 * Errors of one language file (parsed JSON) against the English source. An empty list means the file is complete.
 * @param {string} lang @param {any} text @param {any} source en.json
 * @returns {string[]}
 */
export function validateMaterialsText(lang, text, source) {
  const errors = [];
  const walk = (src, dst, where) => {
    if (kind(src) !== kind(dst)) {
      errors.push(`${where}: ${dst === undefined ? 'missing' : `expected ${kind(src)}, found ${kind(dst)}`}`);
      return;
    }
    if (kind(src) === 'list') {
      if (src.length !== dst.length) errors.push(`${where}: ${dst.length} entries, English has ${src.length}`);
      src.forEach((item, i) => { if (i < dst.length) walk(item, dst[i], `${where}[${i}]`); });
    } else if (kind(src) === 'object') {
      for (const key of Object.keys(src)) walk(src[key], dst[key], where ? `${where}.${key}` : key);
      for (const key of Object.keys(dst)) if (!(key in src)) errors.push(`${where ? `${where}.` : ''}${key}: not in the English file`);
    } else if (kind(src) === 'string') {
      if (dst.trim() === '') errors.push(`${where}: empty`);
      if (dst !== dst.trim()) errors.push(`${where}: leading or trailing space`);
      if (placeholders(src).join() !== placeholders(dst).join()) errors.push(`${where}: placeholders differ from English (${placeholders(src).map((p) => `{${p}}`).join(' ') || 'none'})`);
      const key = where.split('.').pop();
      if (key === 'metaTitle') {
        const n = [...dst].length;
        if (n < TITLE_RANGE[0] || n > TITLE_RANGE[1]) errors.push(`${where}: ${n} characters, allowed ${TITLE_RANGE.join(' to ')}`);
        if (!dst.endsWith(BRAND_SUFFIX)) errors.push(`${where}: must end with "${BRAND_SUFFIX}"`);
      }
      if (key === 'metaDescription' && ([...dst].length < DESCRIPTION_RANGE[0] || [...dst].length > DESCRIPTION_RANGE[1])) {
        errors.push(`${where}: ${[...dst].length} characters, allowed ${DESCRIPTION_RANGE.join(' to ')}`);
      }
      if (lang !== 'en') {
        if (dst === src && src.length >= COPY_MIN_LENGTH && / [a-z]{3,} [a-z]{3,} /.test(src)) errors.push(`${where}: same as the English text (not translated)`);
        // Numbers, grades and standards must survive the translation unchanged (the head title and description
        // are exempt: their length limits can force another wording).
        if (key !== 'metaTitle' && key !== 'metaDescription' && numbersOf(src).join() !== numbersOf(dst).join()) errors.push(`${where}: numbers differ from English (${numbersOf(src).join(' ')} / ${numbersOf(dst).join(' ')})`);
      }
    }
  };
  walk(source, text, '');
  if (text && text.lang !== lang) errors.push(`lang: "${text.lang}", the file name says "${lang}"`);
  const sep = text?.labels?.decimalSeparator;
  if (sep !== '.' && sep !== ',') errors.push('labels.decimalSeparator: must be "." or ","');
  return errors;
}

/** { lang: errors[] } for every <lang>.json in the directory (en included: lengths and brand suffix). */
export function validateAll(dir = I18N_DIR) {
  const source = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'));
  const result = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const lang = file.replace(/\.json$/, '');
    if (!LANGUAGES.includes(lang)) { result[lang] = [`${file}: not a site language`]; continue; }
    try {
      result[lang] = validateMaterialsText(lang, JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')), source);
    } catch (err) {
      result[lang] = [`${file}: ${err.message}`];
    }
  }
  return result;
}

// ─── Generated lists ──────────────────────────────────────────────────────────

const LIST_FILE = path.join(ROOT, 'middleware/data/materialLanguages.ts');
const REGISTRY_FILE = path.join(I18N_DIR, 'index.ts');
const SITEMAP_FILE = path.join(ROOT, 'workers/ops/src/content/sitemap-xml.ts');
const SITEMAP_RE = /(export const MATERIAL_SITEMAP_LANGUAGES: readonly string\[\] = Object\.freeze\(\[)[^\]]*(\]\);)/;
const quoted = (langs) => langs.map((l) => `'${l}'`).join(', ');

/** The three generated texts for a list of complete languages (site order). */
export function generatedFiles(langs, sitemapSource = fs.readFileSync(SITEMAP_FILE, 'utf8')) {
  const list = `// GENERATED by \`node scripts/rebuild/materials-i18n.mjs --write\`: the languages that have a complete
// middleware/data/materials-i18n/<lang>.json, in site language order. Do not edit by hand; add or finish a
// language file and run the script. Material pages are routed, linked, listed in hreflang and in the sitemap for
// these languages only. Kept apart from the texts so the router and the header can read it without loading them.
export const MATERIAL_LANGUAGES = [${quoted(langs)}] as const;
`;
  const registry = `// GENERATED by \`node scripts/rebuild/materials-i18n.mjs --write\`: one import per complete language file.
// Do not edit by hand. Used by the Worker renderer (middleware/renderers/materials.ts); the React pages load one
// language at a time instead (src/lib/materialsText.ts).
import type { MaterialsText } from './types';
${langs.map((l) => `import ${l} from './${l}.json';`).join('\n')}

const TEXTS: Record<string, MaterialsText> = {
${langs.map((l) => `  ${l}: ${l} as unknown as MaterialsText,`).join('\n')}
};

/** The material texts of a language; English when the language has no complete file. */
export function materialsText(lang: string): MaterialsText {
  return TEXTS[lang] ?? TEXTS.en;
}
`;
  if (!SITEMAP_RE.test(sitemapSource)) throw new Error('MATERIAL_SITEMAP_LANGUAGES not found in sitemap-xml.ts');
  const sitemap = sitemapSource.replace(SITEMAP_RE, `$1${quoted(langs)}$2`);
  return { [LIST_FILE]: list, [REGISTRY_FILE]: registry, [SITEMAP_FILE]: sitemap };
}

/** Languages with a file, in site order. */
export function languagesWithFile(dir = I18N_DIR) {
  return LANGUAGES.filter((l) => fs.existsSync(path.join(dir, `${l}.json`)));
}

/** Paths (relative to the repository) of generated files that differ from what the language files call for. */
export function staleGeneratedFiles() {
  const files = generatedFiles(languagesWithFile());
  return Object.keys(files).filter((f) => fs.readFileSync(f, 'utf8') !== files[f]).map((f) => path.relative(ROOT, f));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = validateAll();
  let failed = 0;
  for (const [lang, errors] of Object.entries(result)) {
    console.log(`${lang}: ${errors.length ? `${errors.length} problem(s)` : 'complete'}`);
    for (const e of errors) console.log(`  ${e}`);
    if (errors.length) failed++;
  }
  const missing = LANGUAGES.filter((l) => !(l in result));
  if (missing.length) console.log(`no file yet: ${missing.join(', ')}`);
  if (failed) {
    console.error(`\n${failed} language file(s) incomplete. Nothing written.`);
    process.exit(1);
  }
  if (process.argv.includes('--write')) {
    const files = generatedFiles(languagesWithFile());
    for (const [file, content] of Object.entries(files)) {
      if (fs.readFileSync(file, 'utf8') !== content) {
        fs.writeFileSync(file, content);
        console.log(`updated ${path.relative(ROOT, file)}`);
      }
    }
  } else {
    const stale = staleGeneratedFiles();
    if (stale.length) {
      console.error(`\nOut of date: ${stale.join(', ')}. Run: node scripts/rebuild/materials-i18n.mjs --write`);
      process.exit(1);
    }
  }
}
