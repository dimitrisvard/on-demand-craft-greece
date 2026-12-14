// Tests of the material language files (middleware/data/materials-i18n/<lang>.json) and of their validator.
// Run: node --test scripts/rebuild/materials-i18n.test.mjs (part of `npm run test:node`).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  I18N_DIR, LANGUAGES, languagesWithFile, numbersOf, staleGeneratedFiles, validateAll, validateMaterialsText,
} from './materials-i18n.mjs';

const read = (lang) => JSON.parse(fs.readFileSync(path.join(I18N_DIR, `${lang}.json`), 'utf8'));
const en = read('en');
const clone = (v) => JSON.parse(JSON.stringify(v));

test('every language file on disk is complete: same keys and list lengths as English, meta lengths in range', () => {
  const result = validateAll();
  assert.ok('en' in result, 'en.json is the source and must exist');
  for (const [lang, errors] of Object.entries(result)) {
    assert.deepEqual(errors, [], `${lang}.json:\n  ${errors.join('\n  ')}`);
  }
});

test('the generated language lists match the files (node scripts/rebuild/materials-i18n.mjs --write)', () => {
  assert.deepEqual(staleGeneratedFiles(), []);
  assert.equal(languagesWithFile()[0], 'en');
});

test('this step ships the reference translations: German, French, Spanish', () => {
  for (const lang of ['de', 'fr', 'es']) assert.ok(languagesWithFile().includes(lang), `${lang}.json missing`);
  assert.ok(languagesWithFile().every((l) => LANGUAGES.includes(l)));
});

test('a missing key fails', () => {
  const de = read('de');
  delete de.materials.peek.faq;
  delete de.labels.rating.fair;
  const errors = validateMaterialsText('de', de, en);
  assert.ok(errors.includes('materials.peek.faq: missing'), errors.join('\n'));
  assert.ok(errors.includes('labels.rating.fair: missing'), errors.join('\n'));
});

test('a missing material, a shorter list, an empty string and an unknown key fail', () => {
  const de = read('de');
  delete de.materials['pa12-nylon'];
  de.materials.peek.designNotes.pop();
  de.materials.peek.lead = '';
  de.materials.peek.extra = 'x';
  delete de.materials['steel-c45'].basis.hardness;
  const errors = validateMaterialsText('de', de, en).join('\n');
  assert.match(errors, /materials\.pa12-nylon: missing/);
  assert.match(errors, /materials\.peek\.designNotes: 2 entries, English has 3/);
  assert.match(errors, /materials\.peek\.lead: empty/);
  assert.match(errors, /materials\.peek\.extra: not in the English file/);
  assert.match(errors, /materials\.steel-c45\.basis\.hardness: missing/);
});

test('meta title outside 50 to 60 characters and meta description outside 130 to 155 fail', () => {
  const fr = read('fr');
  fr.index.metaTitle = 'Matériaux | Microns Hub';
  fr.materials.peek.metaTitle = `${'PEEK '.repeat(12)}| Microns Hub`;
  fr.materials.peek.metaDescription = 'PEEK : trop court.';
  fr.materials['pom-acetal'].metaDescription = 'x'.repeat(156);
  fr.materials['pom-acetal'].metaTitle = 'POM (acétal) pour pièces usinées : toutes les propriétés';
  const errors = validateMaterialsText('fr', fr, en).join('\n');
  assert.match(errors, /index\.metaTitle: 23 characters, allowed 50 to 60/);
  assert.match(errors, /materials\.peek\.metaTitle: 73 characters/);
  assert.match(errors, /materials\.peek\.metaDescription: 18 characters, allowed 130 to 155/);
  assert.match(errors, /materials\.pom-acetal\.metaDescription: 156 characters/);
  assert.match(errors, /materials\.pom-acetal\.metaTitle: must end with " \| Microns Hub"/);
});

test('an English copy, a lost placeholder, a changed number and a wrong lang field fail', () => {
  const es = read('es');
  es.materials.peek.lead = en.materials.peek.lead;
  es.labels.ctaTitle = '¿Necesita una pieza?';
  es.materials['aluminium-6061'].tolerances = es.materials['aluminium-6061'].tolerances.replace('±0,05', '±0,5');
  es.lang = 'pt';
  es.labels.decimalSeparator = ';';
  const errors = validateMaterialsText('es', es, en).join('\n');
  assert.match(errors, /materials\.peek\.lead: same as the English text/);
  assert.match(errors, /labels\.ctaTitle: placeholders differ from English \(\{name\}\)/);
  assert.match(errors, /materials\.aluminium-6061\.tolerances: numbers differ/);
  assert.match(errors, /lang: "pt", the file name says "es"/);
  assert.match(errors, /labels\.decimalSeparator/);
});

test('numbers compare across decimal separators; grades and standards are numbers too', () => {
  assert.deepEqual(numbersOf('±0,05 mm bis ±0,1 mm'), numbersOf('±0.05 to ±0.1 mm'));
  assert.deepEqual(numbersOf('1.4301 (EN 10088-3)'), ['1.4301', '10088', '3']);
  assert.notDeepEqual(numbersOf('EN 10088-3'), numbersOf('EN 10088-1'));
});

test('English itself is checked: lengths and brand suffix', () => {
  const copy = clone(en);
  copy.index.metaDescription = 'Too short.';
  assert.match(validateMaterialsText('en', copy, en).join('\n'), /index\.metaDescription: 10 characters/);
  assert.deepEqual(validateMaterialsText('en', en, en), []);
});

test('the React material pages add no JSON-LD: the Worker document is the only source (no duplicate FAQPage)', () => {
  for (const page of ['MaterialPage.tsx', 'MaterialsIndex.tsx']) {
    const source = fs.readFileSync(new URL(`../../src/pages/${page}`, import.meta.url), 'utf8');
    assert.ok(!source.includes('application/ld+json'), `${page} must not render a JSON-LD script`);
  }
});
