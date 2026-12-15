// Appends (or replaces) the section of one batch in docs/seo-audit-2026-12-15/article-repair-log.md from the edit
// files and the check reports (apply.ts). Per article: address, sources with the sentence each supports, internal
// links added, what was removed, figures, standards corrected, what could not be sourced.
//   SEO_REPAIR_WORK=<dir> node log.ts <batch number>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUDIT_DIR, batches, batchName, loadInputs, readEdits, WORK } from './lib';

const n = Number(process.argv[2]);
const inp = loadInputs();
const rows = batches(inp)[n - 1];
const file = join(AUDIT_DIR, 'article-repair-log.md');
const head = '# Article repair log (Phase 7)\n\nOne section per batch of 20 English articles, written by scripts/seo-repair/log.ts from the edit files in repair/edits/. The owner reviews this log as it grows; corrections are applied to the remaining batches.\n';
let text = existsSync(file) ? readFileSync(file, 'utf8') : head;
const title = `## Batch ${batchName(n)}`;
const parts: string[] = [`${title} (${rows.length} articles, change set seo-repair-${batchName(n)})\n`];
for (const r of rows) {
  const e = readEdits(r.slug);
  const repPath = join(WORK, batchName(n), r.slug, 'report.json');
  const rep = existsSync(repPath) ? JSON.parse(readFileSync(repPath, 'utf8')) : null;
  parts.push(`### /en/blog/${r.slug}\n`);
  if (!e) {
    parts.push('Not repaired in this batch (no edit file).\n');
    continue;
  }
  const pool = (id: string) => inp.pool.find((p) => p.id === id) ?? e.new_pool?.find((p) => p.id === id);
  parts.push(`- Title: ${e.title ? `"${r.title}" -> "${e.title}"` : 'unchanged'}; meta title "${e.meta_title}"`);
  if (rep) parts.push(`- Words ${rep.words_before} -> ${rep.words_after}; ${rep.article_links.length} article links; figures ${rep.figures}; check ${rep.errors.length ? `${rep.errors.length} error(s)` : 'OK'}`);
  for (const s of e.log.sources) {
    const p = pool(s.pool_id);
    parts.push(`- Source \`${s.pool_id}\`${p ? ` (${p.publisher}: ${p.title}, ${p.url})` : ''}${e.new_pool?.some((x) => x.id === s.pool_id) ? ' (new entry)' : ''}: "${s.sentence}"`);
  }
  parts.push(`- Internal links: ${e.log.internal_links.join('; ')}`);
  parts.push(`- Removed: ${e.log.removed}`);
  parts.push(`- Figures: ${e.log.figures.join('; ')}`);
  parts.push(`- Standards: ${e.log.standards || 'none'}`);
  parts.push(`- Not sourced / softened: ${e.log.unsourced || 'none'}`);
  if (e.log.notes) parts.push(`- Notes: ${e.log.notes}`);
  parts.push('');
}
const section = parts.join('\n');
const start = text.indexOf(title);
if (start >= 0) {
  const next = text.indexOf('\n## Batch ', start + title.length);
  text = text.slice(0, start) + section + (next >= 0 ? text.slice(next + 1) : '');
} else text = `${text.trimEnd()}\n\n${section}`;
writeFileSync(file, text.trimEnd() + '\n');
console.log(`log: ${batchName(n)} written to ${file}`);
