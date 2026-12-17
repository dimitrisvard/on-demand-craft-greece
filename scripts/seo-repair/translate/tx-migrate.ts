// Builds one data migration from finished translations (tx-step.ts results without problems).
//
//   SEO_REPAIR_WORK=<dir> node tx-migrate.ts <NNNN> <batches, e.g. 1 or 1-3> <languages, e.g. de,fr or all> [--dry-run]
//
// Per result, in the way the translations consumer writes (workers/ops/src/queues/translations.ts):
//   update (the language version exists): the changed fields' current values to article_revisions (change set
//     retranslate-seo-repair-bNN, read in SQL at apply time), then one UPDATE guarded by the row's updated_at at
//     fetch time; slug and status are kept. A row changed since is left alone (tx-fetch.ts and this script again).
//   insert (the language version is missing): one INSERT … SELECT from the English row (featured image and alt, and
//     created_at, so a translation of an older article is not listed as the newest; see migration 0062),
//     only when the group has no row in that language; a revision row (field content, empty old value, change set
//     translate-insert-seo-repair-bNN) marks the row as created here.
//   then every open article_retranslate_requests row of that article and language is closed (status done), only when
//     the row now holds this translation.
// Idempotent: a second run changes nothing.
//
// --fix: a correction round over versions this script already wrote (the terminology audit, 17 Dec 2026). Only rows
//   whose text differs from the live row are written; previous values go to change set termfix-seo-repair-bNN (so
//   the first translation stays recoverable next to the pre-repair text); retranslation requests are left as they are.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TARGET_LANGS } from '../../../workers/ops/src/content/languages';
import { batches, batchName, loadInputs, ROOT } from '../lib';
import { TX, loadTr, type TxResult } from './tx-lib';

const [num, range, langArg] = process.argv.slice(2);
const dry = process.argv.includes('--dry-run');
const fix = process.argv.includes('--fix');
if (!/^\d{4}$/.test(num ?? '') || !range || !langArg) throw new Error('usage: tx-migrate.ts <NNNN> <batches> <langs|all> [--dry-run]');
const [from, to] = range.split('-').map(Number);
const langs = langArg === 'all' ? [...TARGET_LANGS] : langArg.split(',');

const sql = (v: string | null | undefined) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const NOW = "rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00'";
const inp = loadInputs();
const tr = loadTr();
const all = batches(inp);
const out: string[] = [];
const left: string[] = [];
let updates = 0;
let inserts = 0;
let unchanged = 0;

for (let b = from; b <= (to || from); b++) {
  const cs = `seo-repair-${batchName(b)}`;
  for (const r of all[b - 1]) {
    for (const lang of langs) {
      const file = join(TX, 'res', lang, `${r.translation_id}.json`);
      if (!existsSync(file)) {
        left.push(`${lang} ${r.slug}: not translated`);
        continue;
      }
      const t = JSON.parse(readFileSync(file, 'utf8')) as TxResult;
      if (t.problems.length) {
        left.push(`${lang} ${r.slug}: ${t.problems[0]}`);
        continue;
      }
      const row = tr.find((x) => x.translation_id === r.translation_id && x.language === lang) ?? null;
      const next = { title: t.title, content: t.content, excerpt: t.excerpt, meta_title: t.meta_title, meta_description: t.meta_description };
      out.push(`-- ${lang} ${r.slug} (${row ? 'update' : 'insert'})`);
      let holds: string;
      if (row) {
        if (t.mode !== 'update' || t.row_id !== row.id) {
          left.push(`${lang} ${r.slug}: result made for a missing row, but the row exists now (run tx-step.ts again)`);
          out.pop();
          continue;
        }
        const guard = `"id" = ${sql(row.id)} AND "updated_at" = ${sql(row.updated_at)}`;
        const rcs = `${fix ? 'termfix' : 'retranslate'}-${cs}`;
        const changed = (Object.keys(next) as Array<keyof typeof next>).filter((k) => next[k] && next[k] !== (row[k] ?? ''));
        if (fix && !changed.length) {
          unchanged++;
          out.pop();
          continue;
        }
        for (const k of changed) {
          out.push(`INSERT INTO "article_revisions" ("article_id", "language", "field", "old_value", "change_set") SELECT "id", "language", ${sql(k)}, COALESCE("${k}", ''), ${sql(rcs)} FROM "articles" WHERE ${guard} ON CONFLICT ("article_id", "field", "change_set") DO NOTHING;`);
        }
        if (changed.length) out.push(`UPDATE "articles" SET ${changed.map((k) => `"${k}" = ${sql(next[k])}`).join(', ')}, "updated_at" = ${NOW} WHERE ${guard};`);
        holds = `EXISTS (SELECT 1 FROM "article_revisions" WHERE "article_id" = ${sql(row.id)} AND "field" = 'content' AND "change_set" = ${sql(rcs)})`;
        updates++;
        if (fix) {
          out.push('');
          continue;
        }
      } else {
        if (fix) {
          left.push(`${lang} ${r.slug}: no row yet (a --fix round only corrects existing rows)`);
          out.pop();
          continue;
        }
        if (t.mode !== 'insert') {
          left.push(`${lang} ${r.slug}: result made for an existing row that is gone`);
          out.pop();
          continue;
        }
        const absent = `NOT EXISTS (SELECT 1 FROM "articles" WHERE "translation_id" = ${sql(r.translation_id)} AND "language" = ${sql(lang)})`;
        out.push(`INSERT INTO "articles" ("title", "slug", "content", "excerpt", "language", "status", "meta_title", "meta_description", "translation_id", "featured_image", "featured_image_alt", "created_at") SELECT ${sql(next.title)}, ${sql(t.slug)}, ${sql(next.content)}, ${sql(next.excerpt)}, ${sql(lang)}, 'published', ${sql(next.meta_title)}, ${sql(next.meta_description)}, "translation_id", "featured_image", "featured_image_alt", "created_at" FROM "articles" WHERE "id" = ${sql(r.id)} AND "language" = 'en' AND ${absent} ON CONFLICT DO NOTHING;`);
        out.push(`INSERT INTO "article_revisions" ("article_id", "language", "field", "old_value", "change_set") SELECT "id", "language", 'content', '', ${sql(`translate-insert-${cs}`)} FROM "articles" WHERE "translation_id" = ${sql(r.translation_id)} AND "language" = ${sql(lang)} AND "slug" = ${sql(t.slug)} ON CONFLICT ("article_id", "field", "change_set") DO NOTHING;`);
        holds = `EXISTS (SELECT 1 FROM "articles" WHERE "translation_id" = ${sql(r.translation_id)} AND "language" = ${sql(lang)} AND "slug" = ${sql(t.slug)})`;
        inserts++;
      }
      out.push(`UPDATE "article_retranslate_requests" SET "status" = 'done', "done_at" = ${NOW}, "error" = NULL WHERE "translation_id" = ${sql(r.translation_id)} AND "language" = ${sql(lang)} AND "status" <> 'done' AND ${holds};`);
      out.push('');
    }
  }
}

const name = `${num}_seo_${fix ? 'termfix' : 'translate'}_${batchName(from)}${to && to !== from ? `_${batchName(to)}` : ''}_${langArg === 'all' ? 'all' : langs.join('_')}.sql`;
const head = fix
  ? `-- SEO work order (15 Dec 2026), Phase 8: data only. Terminology corrections to translations this series already
-- wrote, batch(es) ${range}, language(s) ${langs.join(', ')}: ${updates} rows corrected. Found by the terminology audit
-- of 17 Dec 2026 (wrong-sense, invented and untranslated technical terms, checked against the English in context),
-- corrected by agents and passed again through the pipeline's translation checks (tx-step.ts). Generated by
-- scripts/seo-repair/translate/tx-migrate.ts --fix. Previous values in article_revisions (change set
-- termfix-seo-repair-bNN). UPDATEs are guarded by the row's updated_at at fetch time; idempotent.
`
  : `-- SEO work order (15 Dec 2026), Phase 8: data only. Translations of the repaired English articles, batch(es)
-- ${range}, language(s) ${langs.join(', ')}: ${updates} retranslated in place, ${inserts} new language versions. Written by
-- translator agents through the pipeline's translateToLanguage() (the AI Gateway route answered 402), generated by
-- scripts/seo-repair/translate/tx-migrate.ts. Previous values in article_revisions (change sets
-- retranslate-seo-repair-bNN; new rows marked translate-insert-seo-repair-bNN). UPDATEs are guarded by the row's
-- updated_at at fetch time; inserts only where the language version is missing; idempotent.
`;
const longest = Math.max(0, ...out.map((s) => Buffer.byteLength(s)));
console.log(`${name}: ${updates} updates, ${inserts} inserts, ${unchanged} unchanged, ${left.length} left out; ${Buffer.byteLength(out.join('\n'))} bytes; longest statement ${longest} bytes`);
for (const l of left.slice(0, 40)) console.log(`  left out: ${l}`);
if (longest > 95_000) throw new Error('a statement is over 95 KB (D1 limit 100 KB)');
if (!dry && updates + inserts > 0) {
  writeFileSync(join(ROOT, 'workers/ops/migrations', name), `${head}\n${out.join('\n')}`);
  const regPath = join(ROOT, 'scripts/phase7/schema/data-migrations.json');
  const reg = JSON.parse(readFileSync(regPath, 'utf8'));
  reg.migrations[name] = fix
    ? `SEO work order (15 Dec 2026) Phase 8: data only. Terminology corrections to translations of repaired English articles (batches ${range}, ${langs.join(', ')}): ${updates} rows corrected after the 17 Dec 2026 terminology audit. Previous values in article_revisions (termfix change sets). Generated by scripts/seo-repair/translate/tx-migrate.ts --fix.`
    : `SEO work order (15 Dec 2026) Phase 8: data only. Translations of repaired English articles (batches ${range}, ${langs.join(', ')}): ${updates} retranslated in place, ${inserts} new language versions; open retranslation requests closed. Previous values in article_revisions. Generated by scripts/seo-repair/translate/tx-migrate.ts.`;
  writeFileSync(regPath, JSON.stringify(reg, null, 2) + '\n');
  console.log(`wrote workers/ops/migrations/${name}`);
}
