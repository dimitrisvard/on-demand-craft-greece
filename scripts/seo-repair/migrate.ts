// Builds the data migration of one repaired batch from the live rows of the moment (run fetch.ts first).
//
//   SEO_REPAIR_WORK=<dir> node migrate.ts <batch number> <migration number> [--dry-run]
//
// Per article whose edit file passes every check (lib.ts validate()) against the CURRENT live body:
//   1. new pool entries of the edit file (INSERT … ON CONFLICT DO NOTHING)
//   2. previous title, meta_title, meta_description, excerpt and content to article_revisions (change set
//      seo-repair-bNN), guarded by id and the live updated_at read now
//   3. one UPDATE of the row, guarded the same way (a row changed since is left alone)
//   4. article_outbound_links of the translation group (the one or two sources, position 1 and 2), and one
//      article_retranslate_requests row per target language (status pending), both only when step 2 wrote
//      the content revision (that row is the proof that this migration changed the article)
// Articles with errors, or without an edit file, are listed and left out. Idempotent: a second run changes nothing.

import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { linkRefsOf } from '../../workers/shared/src/content/links';
import { TARGET_LANGS } from '../../workers/ops/src/content/languages';
import { batches, batchName, loadInputs, preClean, readEdits, repairedBody, validate, ROOT } from './lib';

const n = Number(process.argv[2]);
const num = process.argv[3];
const dry = process.argv.includes('--dry-run');
if (!Number.isInteger(n) || !/^\d{4}$/.test(num ?? '')) throw new Error('usage: migrate.ts <batch> <NNNN> [--dry-run]');

const sql = (v: string | null | undefined) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const NOW = "rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'";
const CS = `seo-repair-${batchName(n)}`;
const inp = loadInputs();
const rows = batches(inp)[n - 1];
const out: string[] = [];
const done: string[] = [];
const left: string[] = [];
const newPool = new Map<string, NonNullable<ReturnType<typeof readEdits>>['new_pool']>();

for (const r of rows) {
  const e = readEdits(r.slug);
  if (!e) {
    left.push(`${r.slug}: no edit file`);
    continue;
  }
  const base = preClean(r.content, inp).html;
  const body = repairedBody(base, e, inp);
  const rep = validate(r.slug, base, body.html, e, inp);
  const errors = [...body.errors, ...body.unresolved.map((u) => `unresolved ${u}`), ...rep.errors];
  if (errors.length) {
    left.push(`${r.slug}: ${errors.length} error(s): ${errors[0]}`);
    continue;
  }
  const next: Record<string, string> = { content: body.html, meta_title: e.meta_title.trim(), meta_description: e.meta_description.trim(), excerpt: e.excerpt.trim() };
  if (e.title && e.title.trim() !== r.title) next.title = e.title.trim();
  const prev: Record<string, string | null> = { content: r.content, meta_title: r.meta_title, meta_description: r.meta_description, excerpt: r.excerpt, title: r.title };
  const guard = `"id" = ${sql(r.id)} AND "updated_at" = ${sql(r.updated_at)}`;
  const applied = `EXISTS (SELECT 1 FROM "article_revisions" WHERE "article_id" = ${sql(r.id)} AND "field" = 'content' AND "change_set" = ${sql(CS)})`;
  out.push(`-- ${r.slug} (${rep.words_before} -> ${rep.words_after} words; sources ${rep.sources.join(', ')})`);
  for (const p of e.new_pool ?? []) {
    if (newPool.has(p.id)) continue;
    newPool.set(p.id, [p]);
    out.push(`INSERT INTO "outbound_link_pool" ("id", "publisher", "kind", "title", "url", "url_by_lang", "lang", "supports", "status", "verified", "added_by", "note") VALUES (${sql(p.id)}, ${sql(p.publisher)}, ${sql(p.kind)}, ${sql(p.title)}, ${sql(p.url)}, '{}', ${sql(p.lang ?? 'en')}, ${sql(p.supports)}, 'active', ${sql(p.verified)}, 'seo-repair', ${sql(`admitted for ${r.slug}`)}) ON CONFLICT ("id") DO NOTHING;`);
  }
  for (const k of Object.keys(next)) {
    if (next[k] === (prev[k] ?? '')) continue;
    out.push(`INSERT INTO "article_revisions" ("article_id", "language", "field", "old_value", "change_set") SELECT "id", "language", ${sql(k)}, "${k}", ${sql(CS)} FROM "articles" WHERE ${guard} ON CONFLICT ("article_id", "field", "change_set") DO NOTHING;`);
  }
  const sets = Object.entries(next).map(([k, v]) => `"${k}" = ${sql(v)}`).join(', ');
  out.push(`UPDATE "articles" SET ${sets}, "updated_at" = ${NOW} WHERE ${guard};`);
  const sources = linkRefsOf(body.html).filter((x) => x.kind === 'src').map((x) => (x as { id: string }).id);
  out.push(`DELETE FROM "article_outbound_links" WHERE "translation_id" = ${sql(r.translation_id)} AND ${applied};`);
  sources.forEach((id, i) => {
    const sentence = e.log.sources.find((s) => s.pool_id === id)?.sentence ?? null;
    out.push(`INSERT INTO "article_outbound_links" ("translation_id", "pool_id", "position", "supports_sentence") SELECT ${sql(r.translation_id)}, ${sql(id)}, ${i + 1}, ${sql(sentence)} WHERE ${applied} ON CONFLICT ("translation_id", "pool_id") DO NOTHING;`);
  });
  const values = TARGET_LANGS.map((l) => `(${sql(r.translation_id)}, '${l}', ${sql(CS)}, 'pending', 0)`).join(', ');
  out.push(`INSERT INTO "article_retranslate_requests" ("translation_id", "language", "change_set", "status", "attempts") SELECT * FROM (VALUES ${values}) WHERE ${applied} ON CONFLICT ("translation_id", "language", "change_set") DO NOTHING;`);
  out.push('');
  done.push(r.slug);
}

const file = `workers/ops/migrations/${num}_seo_repair_${batchName(n)}.sql`;
const head = `-- SEO work order (15 Dec 2026), Phase 7 and 8: data only. Batch ${batchName(n)} of the English article repair
-- (docs/seo-audit-2026-12-15/repair/, log in article-repair-log.md), generated by scripts/seo-repair/migrate.ts from
-- the edit files and the live rows read just before. ${done.length} articles: body, title fields, sources
-- (article_outbound_links), and one retranslation request per language (article_retranslate_requests, drained by
-- the ops cron into the translations queue). Previous values in article_revisions (change set ${CS}). Every UPDATE
-- is guarded by the row's updated_at at generation time, so a row changed since is skipped; idempotent.
`;
const text = `${head}\n${out.join('\n')}`;
const longest = Math.max(...out.map((s) => Buffer.byteLength(s)));
console.log(`${batchName(n)}: ${done.length} articles in the migration, ${left.length} left out; longest statement ${longest} bytes`);
for (const l of left) console.log(`  left out: ${l}`);
if (longest > 95_000) throw new Error('a statement is over 95 KB (D1 limit 100 KB)');
if (!dry && done.length) {
  writeFileSync(join(ROOT, file), text);
  const regPath = join(ROOT, 'scripts/phase7/schema/data-migrations.json');
  const reg = JSON.parse(readFileSync(regPath, 'utf8'));
  reg.migrations[`${num}_seo_repair_${batchName(n)}.sql`] = `SEO work order (15 Dec 2026) Phase 7 and 8: data only. English article repair batch ${batchName(n)} (${done.length} articles): bodies, title fields, sources and retranslation requests. Previous values in article_revisions (change set ${CS}). Generated by scripts/seo-repair/migrate.ts.`;
  writeFileSync(regPath, JSON.stringify(reg, null, 2) + '\n');
  console.log(`wrote ${file}`);
}
