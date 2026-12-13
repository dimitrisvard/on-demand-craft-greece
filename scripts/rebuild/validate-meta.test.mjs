// node --test scripts/rebuild/validate-meta.test.mjs  (also part of `npm run test:node`)
// Rebuild Phase 2 item 4: the title / description rules, the shared page-meta table, and the 0003 data migration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BRAND_SUFFIX, LANGUAGES, cpLength, validateDescription, validatePageMetaTable, validateRows, validateTitle,
} from './validate-meta.mjs';
import { MIGRATION, META_ROWS, buildMigration, getPath, splitSentences, sql } from './build-meta-migration.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TABLE = JSON.parse(readFileSync(`${ROOT}middleware/labels/page-meta.json`, 'utf8'));
const MIGRATION_SQL = readFileSync(`${ROOT}${MIGRATION}`, 'utf8');

const GOOD_TITLE = 'CNC Machining Service: Custom Metal Parts | Microns Hub'; // 54
const GOOD_DESC = 'Microns Hub machines custom metal and plastic parts in Heraklion, Greece, from one prototype to production batches, with a free review of every CAD upload.';

test('characters are counted as code points', () => {
  assert.equal(cpLength('Ε.Ε.'), 4);
  assert.equal(cpLength('ő😀'), 2);
});

test('a title of 50-60 characters with the primary term first and the brand last passes', () => {
  assert.deepEqual(validateTitle(GOOD_TITLE, { primary: 'CNC Machining Service' }), []);
  assert.ok(validateTitle('CNC Machining | Microns Hub').some((p) => /characters/.test(p)), 'too short');
  assert.ok(validateTitle(`CNC Machining Service for Custom Metal Parts in Every EU Country${BRAND_SUFFIX}`).some((p) => /characters/.test(p)), 'too long');
  assert.ok(validateTitle('Microns Hub: CNC Machining Service for Custom Metal Parts').some((p) => /end with/.test(p)));
  assert.ok(validateTitle('Microns Hub CNC Machining Service, Custom Parts | Microns Hub').some((p) => /exactly once|not start/.test(p)));
  assert.ok(validateTitle(GOOD_TITLE, { primary: 'Sheet Metal' }).some((p) => /primary term/.test(p)));
  assert.ok(validateTitle('CNC Machining Service: Custom Metal Parts... | Microns Hub').some((p) => /ellipsis/.test(p)));
});

test('a description of 130-155 characters made of complete sentences passes; truncation is refused', () => {
  assert.ok(cpLength(GOOD_DESC) >= 130 && cpLength(GOOD_DESC) <= 155, String(cpLength(GOOD_DESC)));
  assert.deepEqual(validateDescription(GOOD_DESC), []);
  assert.ok(validateDescription(`${GOOD_DESC.slice(0, 140)}…`).some((p) => /ellipsis/.test(p)));
  assert.ok(validateDescription(GOOD_DESC.slice(0, 140)).some((p) => /complete sentence/.test(p)));
  assert.ok(validateDescription(`micro${GOOD_DESC.slice(5)}`).some((p) => /capital/.test(p)));
  assert.ok(validateDescription('Too short.').some((p) => /characters/.test(p)));
  assert.ok(validateDescription(`${GOOD_DESC} More text that makes it far too long.`).some((p) => /characters/.test(p)));
});

test('validateRows checks exported rows', () => {
  assert.deepEqual(validateRows([{ slug: 'cnc', language: 'en', title: GOOD_TITLE, meta_description: GOOD_DESC }]), []);
  assert.equal(validateRows([{ slug: 'cnc', language: 'en', title: 'x', meta_description: 'y' }]).length, 1);
});

test('page-meta.json: every page in all 14 languages passes the rules', () => {
  assert.equal(LANGUAGES.length, 14);
  const ids = Object.keys(TABLE).filter((k) => !k.startsWith('$'));
  assert.equal(ids.length, 17);
  assert.deepEqual(validatePageMetaTable(TABLE, LANGUAGES), []);
});

test('page-meta.json makes no unconfirmed claims and no network positioning (FACTS.md rule 8)', () => {
  const banned = /supplier network|marketplace|ISO 9001|ISO 13485|AS9100|IATF|certified|working day|24 h|within \d|no markups?|\d+[–-]\d+ days/i;
  for (const [id, byLang] of Object.entries(TABLE)) {
    if (id.startsWith('$')) continue;
    for (const [lang, e] of Object.entries(byLang)) assert.doesNotMatch(`${e.title} ${e.description}`, banned, `${id}/${lang}`);
  }
  assert.match(TABLE.home.en.description, /direct manufacturer/);
});

test('the sentence splitter keeps abbreviations and splits real sentences', () => {
  assert.deepEqual(splitSentences('Wir fräsen z. B. Aluminium. Dann eloxieren wir.'), ['Wir fräsen z. B. Aluminium.', 'Dann eloxieren wir.']);
  assert.deepEqual(splitSentences('One. Two? 3 parts.'), ['One.', 'Two?', '3 parts.']);
  assert.equal(getPath([{ a: ['x', 'y'] }], '$[0].a[1]'), 'y');
  assert.equal(sql("it's"), "'it''s'");
});

test('buildMigration: guarded statements, positions mapped onto every language, refusals reported', () => {
  const row = (language, lead, faq) => ({ slug: 'cnc-machining', language, title: 'Old', meta_description: 'Old.', tagline: 'Milling — parts in 5 days',
    lead_paragraph: lead, faq, capabilities: [{ label: 'a' }, { label: 'b' }, { label: 'c' }, { label: 'd' }, { label: 'Swiss' }, { label: 'EDM' }],
    applications: [], process_steps: [], differentiators: [], lead_times: [{ process: 'x' }] });
  const content = [];
  const service = LANGUAGES.map((l) => row(l, 'We mill parts. Prototype parts ship in 5 days. Ask us.', [{ question: 'q0', answer: 'a' }]));
  const res = buildMigration(content, service, TABLE);
  // a real snapshot has every row; here most are missing, which is reported, never silently skipped
  assert.ok(res.problems.some((p) => /no row content_pages\/home\/en/.test(p)));
  assert.ok(res.problems.some((p) => p.startsWith('service_pages/cnc-machining/en faq[2].answer')), 'paths missing in the fixture are reported');
  const lines = res.sql.split('\n');
  const title = lines.find((l) => l.startsWith('UPDATE service_pages SET title') && l.includes("language = 'de'"));
  assert.ok(title.includes(sql(TABLE['cnc-machining'].de.title)));
  assert.match(title, /AND \(title IS NOT .* OR meta_description IS NOT .*\);$/);
  const lead = lines.find((l) => l.startsWith('UPDATE service_pages SET lead_paragraph') && l.includes("language = 'fi'"));
  assert.ok(lead.includes("lead_paragraph = 'We mill parts. Ask us.'") && lead.endsWith("AND lead_paragraph = 'We mill parts. Prototype parts ship in 5 days. Ask us.';"));
  assert.ok(lines.some((l) => l.startsWith("UPDATE service_pages SET tagline = 'Milling'") && l.endsWith("AND tagline = 'Milling — parts in 5 days';")));
  assert.ok(lines.some((l) => l.includes("SET capabilities = json_remove(capabilities, '$[5]')") && l.includes("json_extract(capabilities, '$[5].label') = 'EDM'")));
  assert.ok(lines.some((l) => l.startsWith("UPDATE service_pages SET lead_times = '[]'") && l.endsWith("AND lead_times <> '[]';")));
  for (const l of lines.filter((x) => x.startsWith('UPDATE'))) assert.match(l, /updated_at = \(rtrim\(rtrim\(strftime/);
});

test('0003 migration: every page-meta title and description of a row-backed page is in the file, guarded and idempotent', () => {
  assert.doesNotMatch(MIGRATION_SQL, /^\s*(CREATE|ALTER|DROP|PRAGMA|BEGIN|COMMIT|INSERT|DELETE)\b/im);
  for (const [id, [table, slug]] of Object.entries(META_ROWS)) {
    for (const lang of LANGUAGES) {
      const { title, description } = TABLE[id][lang];
      const head = `UPDATE ${table} SET title = ${sql(title)}, meta_description = ${sql(description)},`;
      const line = MIGRATION_SQL.split('\n').find((l) => l.startsWith(head));
      assert.ok(line, `${id}/${lang}`);
      assert.ok(line.includes(`WHERE slug = ${sql(slug)} AND language = ${sql(lang)} AND (title IS NOT`), `${id}/${lang}`);
    }
  }
  for (const l of MIGRATION_SQL.split('\n').filter((x) => x.startsWith('UPDATE'))) {
    assert.match(l, /^UPDATE (content_pages|service_pages) SET .* WHERE slug = '[^']+' AND language = '[a-z]{2}' AND .+;$/);
  }
});

test('positioning copy: every new text has all 14 languages and states no lead time or response time', async () => {
  const { T } = await import('./meta-positioning/texts.mjs');
  const { R } = await import('./meta-positioning/texts-review.mjs');
  const time = /\b\d+\s*(–|-)?\s*\d*\s*(working )?(days?|weeks?|hours?)\b|working day|same[- ]day/i;
  for (const [key, byLang] of Object.entries({ ...T, ...R })) {
    if (key === 'BLOG_META') continue; // the blog body is rendered in English only
    for (const lang of LANGUAGES) assert.equal(typeof byLang[lang], 'string', `${key}/${lang}`);
    assert.doesNotMatch(byLang.en, time, key);
  }
});
