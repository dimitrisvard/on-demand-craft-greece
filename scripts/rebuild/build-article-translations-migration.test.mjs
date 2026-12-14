// Checks of migration 0005_rebuild_article_translations.sql (step fix-articles): it is what the generator produces,
// it runs as SQLite (node:sqlite), changes each planned field once and nothing on a second run, skips rows edited
// since the snapshot, and the new values are not English, keep the HTML structure, links and numbers of the old
// body, and stay within the length limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { looksEnglish } from './build-i18n-rows-migration.mjs';
import {
  MIGRATION, LIMITS, buildMigration, loadOld, loadPlan, numberTokens, planProblems, rowProblems, tagSequence, textBlocks,
} from './build-article-translations-migration.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const SQL = readFileSync(join(ROOT, MIGRATION), 'utf8');
const plan = loadPlan();
const old = loadOld();

function articlesTable() {
  const schema = readFileSync(join(ROOT, 'workers/ops/migrations/0001_schema.sql'), 'utf8');
  const create = schema.match(/CREATE TABLE "articles" \([\s\S]*?\n\);/);
  assert.ok(create, 'CREATE TABLE "articles" found in 0001');
  const db = new DatabaseSync(':memory:');
  db.exec(create[0].replace(/,\s*CONSTRAINT "articles_author_id_fkey"[^\n]*/, ''));
  return db;
}

function seed(db, rows = old) {
  const insert = db.prepare('INSERT INTO articles (id, title, slug, content, excerpt, language, status, meta_title, meta_description, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const [id, r] of Object.entries(rows)) {
    insert.run(id, r.title ?? `title ${id}`, r.slug, r.content ?? `<p>body ${id}</p>`, r.excerpt ?? null, r.language, r.status, r.meta_title ?? null, r.meta_description ?? null, '2026-12-01T00:00:00+00:00');
  }
}

const changes = (db) => db.prepare('SELECT total_changes() AS n').get().n;
const statementCount = plan.reduce((n, r) => n + Object.keys(r.next).length, 0);

test('the committed migration is what the generator produces from the files', () => {
  assert.equal(SQL, buildMigration().sqlText);
});

test('the migration is listed as a data-only migration', () => {
  const list = JSON.parse(readFileSync(join(ROOT, 'scripts/phase7/schema/data-migrations.json'), 'utf8')).migrations;
  assert.ok(list['0005_rebuild_article_translations.sql']);
  assert.doesNotMatch(SQL, /^\s*(CREATE|ALTER|DROP|PRAGMA|BEGIN|COMMIT|DELETE|INSERT)\b/im);
});

test('it runs in SQLite, writes every planned value once and nothing on a second run', () => {
  const db = articlesTable();
  seed(db);
  const before = changes(db);
  db.exec(SQL);
  assert.equal(changes(db) - before, statementCount, 'one row changed per statement');
  for (const row of plan) {
    const got = db.prepare('SELECT * FROM articles WHERE id = ?').get(row.id);
    for (const [k, v] of Object.entries(row.next)) assert.equal(got[k], v, `${row.language}/${row.slug} ${k}`);
    assert.notEqual(got.updated_at, '2026-12-01T00:00:00+00:00');
  }
  const second = changes(db);
  db.exec(SQL);
  assert.equal(changes(db), second, 'a second run changes nothing');
  db.close();
});

test('a field edited since the snapshot is left alone', () => {
  const db = articlesTable();
  const edited = structuredClone(old);
  const fi = plan.find((r) => r.language === 'fi');
  edited[fi.id].title = 'Muokattu otsikko';
  seed(db, edited);
  db.exec(SQL);
  const got = db.prepare('SELECT title, meta_title FROM articles WHERE id = ?').get(fi.id);
  assert.equal(got.title, 'Muokattu otsikko');
  assert.equal(got.meta_title, fi.next.meta_title, 'the other fields of the row are still written');
  db.close();
});

test('no statement reaches the D1 limit of 100 KB', () => {
  for (const line of SQL.split('\n').filter((l) => l.startsWith('UPDATE'))) assert.ok(Buffer.byteLength(line) < 100_000);
});

test('the new values pass every check: not English, limits, structure, links, numbers', () => {
  assert.deepEqual(planProblems(plan, old), []);
});

test('the three fully English articles are translated in full', () => {
  const full = plan.filter((r) => r.full);
  assert.deepEqual(full.map((r) => r.language).sort(), ['de', 'fi', 'sv']);
  for (const row of full) {
    const before = old[row.id];
    assert.ok(textBlocks(before.content).filter((t) => looksEnglish(t, row.language)).length > 40, `${row.language} was English`);
    assert.deepEqual(Object.keys(row.next).sort(), ['content', 'excerpt', 'meta_description', 'meta_title', 'title']);
    assert.equal(tagSequence(row.next.content).length, tagSequence(before.content).length);
    assert.equal(textBlocks(row.next.content).filter((t) => looksEnglish(t, row.language)).length, 0);
  }
});

test('the checks catch English text, a lost number, a changed link and a value out of limits', () => {
  const fi = plan.find((r) => r.language === 'fi');
  const before = old[fi.id];
  const bad = (next) => rowProblems({ ...fi, next: { ...fi.next, ...next } }, before);
  assert.match(bad({ excerpt: 'Learn how to calculate the clamp tonnage for your injection molded part and avoid flash with this guide.' }).join('\n'), /looks English/);
  assert.match(bad({ content: fi.next.content.replace('15 000 mm²', '16 000 mm²') }).join('\n'), /numbers differ/);
  assert.match(bad({ content: fi.next.content.replace('href="/fi/palvelut"', 'href="/en/services"') }).join('\n'), /structure differs/);
  assert.match(bad({ content: fi.next.content.replace('Tarvitsetko korkeaa tarkkuutta? <a', 'Tarvitsetko korkeaa tarkkuutta?<a') }).join('\n'), /missing space/);
  assert.match(bad({ meta_title: 'Liian lyhyt' }).join('\n'), /characters, wanted 45-60/);
  assert.match(bad({ excerpt: fi.next.excerpt.replace(/\.$/, '') }).join('\n'), /complete sentence/);
  assert.deepEqual(LIMITS.meta_description, [130, 155]);
  assert.ok(numberTokens('15,000 mm² and 1.5').has('15000') && numberTokens('15 000 mm² ja 1,5').has('15000'));
});
