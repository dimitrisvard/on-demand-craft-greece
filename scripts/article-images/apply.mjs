#!/usr/bin/env node
// Puts the article pictures on the live site (D1 microns-db): for every English article of manifest.json and every
// translation sharing its translation_id it sets featured_image (absolute URL) and featured_image_alt (the row's own
// title, so the alt text is in the page's language), and inserts the in-text picture once into content, just before
// the first real section heading (after a Key Takeaways list when there is one). The picture's alt text is that
// heading, in the row's language.
//
//   node scripts/article-images/apply.mjs dry     counts and samples only, writes nothing
//   node scripts/article-images/apply.mjs write   backs up the touched columns once, then writes
//
// Needs CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID and workers/ops installed (wrangler). Idempotent: a row whose
// content already holds its picture keeps its content. Writes scripts/article-images/report-apply.json.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const opsDir = join(root, 'workers/ops');
const SITE = 'https://www.micronshub.eu';
const DB = 'microns-db';
const BACKUP = 'articles_img_backup_20261219';
const mode = process.argv[2];
if (mode !== 'dry' && mode !== 'write') {
  console.error('usage: apply.mjs dry|write');
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const tmp = mkdtempSync(join(tmpdir(), 'artimg-'));

function wrangler(args) {
  return execFileSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', ...args], {
    cwd: opsDir,
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}
function query(sql) {
  const out = wrangler(['--json', '--command', sql]);
  const parsed = JSON.parse(out.slice(out.indexOf('[')));
  return parsed[0].results;
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (h) =>
  h
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Where the in-text picture goes and its alt text. */
function placement(content, title) {
  const h2s = [...content.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
  if (h2s.length === 0) {
    const p = content.indexOf('</p>');
    return { at: p >= 0 ? p + 4 : 0, alt: title, rule: 'no-h2' };
  }
  let k = 0;
  if (h2s.length > 1) {
    const between = content.slice(h2s[0].index + h2s[0][0].length, h2s[1].index).trim();
    if (/^<(ul|ol)\b/i.test(between)) k = 1; // first section is a takeaways list
  }
  const h = h2s[k];
  return { at: h.index, alt: text(h[1]) || title, rule: k === 1 ? 'after-list' : 'first-h2' };
}

// 1. Every picture must already be served by the site.
const missing = [];
for (const a of manifest) {
  for (const f of [a.featured.file, a.detail.file]) {
    const r = await fetch(`${SITE}/${f}`, { method: 'HEAD' });
    const ct = r.headers.get('content-type') || '';
    if (r.status !== 200 || !ct.startsWith('image/')) missing.push(`${f} ${r.status} ${ct}`);
  }
}
const report = { at: new Date().toISOString(), mode, missingPictures: missing.length, missingSample: missing.slice(0, 10) };
if (missing.length) {
  writeFileSync(join(here, 'report-apply.json'), JSON.stringify(report, null, 1) + '\n');
  console.log(`::error title=pictures not live::${missing.length} missing, e.g. ${missing.slice(0, 3).join('; ')}`);
  process.exit(1);
}

// 2. Read the rows and build the updates.
const now = new Date().toISOString();
const updates = [];
const perLang = {};
const rules = {};
const samples = [];
let already = 0;
const noTranslationRows = [];
for (let i = 0; i < manifest.length; i += 8) {
  const chunk = manifest.slice(i, i + 8);
  const tids = chunk.map((a) => a.tid).filter(Boolean);
  const ids = chunk.map((a) => a.enId);
  const rows = query(
    `SELECT id, language, title, content, translation_id FROM articles WHERE ${tids.length ? `translation_id IN (${tids.map(q).join(',')}) OR ` : ''}id IN (${ids.map(q).join(',')})`,
  );
  for (const a of chunk) {
    const mine = rows.filter((r) => r.id === a.enId || (a.tid && r.translation_id === a.tid));
    if (mine.length < 2) noTranslationRows.push(a.slug);
    for (const r of mine) {
      const featuredUrl = `${SITE}/${a.featured.file}`;
      let content = r.content || '';
      const detailSrc = `/${a.detail.file}`;
      if (content.includes(detailSrc)) {
        already++;
      } else {
        const p = placement(content, r.title);
        const fig = `<figure class="article-figure"><img src="${detailSrc}" alt="${esc(p.alt)}" width="${a.detail.w}" height="${a.detail.h}" loading="lazy" decoding="async" /></figure>\n`;
        content = content.slice(0, p.at) + fig + content.slice(p.at);
        rules[p.rule] = (rules[p.rule] || 0) + 1;
        if (samples.length < 12 && (r.language === 'en' || samples.length % 3 === 0))
          samples.push({ lang: r.language, slug: a.slug, rule: p.rule, alt: p.alt, around: content.slice(Math.max(0, p.at - 80), p.at + fig.length + 60) });
      }
      perLang[r.language] = (perLang[r.language] || 0) + 1;
      updates.push(
        `UPDATE articles SET featured_image = ${q(featuredUrl)}, featured_image_alt = ${q(r.title)}, content = ${q(content)}, updated_at = ${q(now)} WHERE id = ${q(r.id)};`,
      );
    }
  }
}
Object.assign(report, { rows: updates.length, perLang, rules, alreadyHadPicture: already, articlesWithoutTranslations: noTranslationRows, samples });

// 3. Write (backup first, once).
if (mode === 'write') {
  wrangler(['--command', `CREATE TABLE IF NOT EXISTS ${BACKUP} AS SELECT id, featured_image, featured_image_alt, content, updated_at FROM articles`]);
  report.backupRows = query(`SELECT count(*) AS n FROM ${BACKUP}`)[0].n;
  let written = 0;
  for (let i = 0; i < updates.length; i += 20) {
    const file = join(tmp, `batch-${i}.sql`);
    writeFileSync(file, updates.slice(i, i + 20).join('\n') + '\n');
    let ok = false;
    for (let t = 1; t <= 3 && !ok; t++) {
      try {
        wrangler(['--file', file, '--yes']);
        ok = true;
      } catch (e) {
        if (t === 3) {
          report.writeError = `batch at ${i}: ${String(e.stderr || e.message).slice(0, 400)}`;
        }
      }
    }
    if (!ok) break;
    written += Math.min(20, updates.length - i);
  }
  report.written = written;
  report.verify = query(
    `SELECT language, count(*) AS rows, sum(featured_image LIKE '${SITE}/blog-images/%') AS featured, sum(instr(content, '/blog-images/') > 0) AS inText FROM articles WHERE status = 'published' GROUP BY language ORDER BY language`,
  );
}
writeFileSync(join(here, 'report-apply.json'), JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ ...report, samples: report.samples.length }, null, 1));
console.log(`::notice title=apply ${mode}::rows ${report.rows}, written ${report.written ?? '-'}, already ${report.alreadyHadPicture}, rules ${JSON.stringify(report.rules)}, langs ${Object.keys(report.perLang || {}).length}, no-translation ${report.articlesWithoutTranslations.length}${report.writeError ? ', ERROR ' + report.writeError.slice(0, 200) : ''}`);
if (report.writeError) process.exit(1);
