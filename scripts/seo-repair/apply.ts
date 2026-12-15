// Applies the edit file of each article to its pre-cleaned body and runs every check (lib.ts validate()).
// Writes out.html and report.json next to base.html; prints one line per article; exit code 1 when any article
// has an error.
//   SEO_REPAIR_WORK=<dir> node apply.ts <batch number> [slug ...]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { batchName, loadInputs, readEdits, repairedBody, validate, WORK } from './lib';

const n = Number(process.argv[2]);
const only = process.argv.slice(3);
const dir = join(WORK, batchName(n));
const slugs = only.length ? only : readFileSync(join(dir, 'slugs.txt'), 'utf8').split('\n').filter(Boolean);
const inp = loadInputs();
let failed = 0;
for (const slug of slugs) {
  const d = join(dir, slug);
  const basePath = join(d, 'base.html');
  if (!existsSync(basePath)) {
    console.log(`MISSING ${slug}: no base.html (run prepare.ts ${n})`);
    failed++;
    continue;
  }
  const e = readEdits(slug);
  if (!e) {
    console.log(`TODO    ${slug}: no edit file`);
    failed++;
    continue;
  }
  const base = readFileSync(basePath, 'utf8');
  const body = repairedBody(base, e, inp);
  const report = validate(slug, base, body.html, e, inp);
  report.errors.unshift(...body.errors, ...body.unresolved.map((u) => `unresolved link ${u}`));
  writeFileSync(join(d, 'out.html'), body.html);
  writeFileSync(join(d, 'report.json'), JSON.stringify(report, null, 2));
  const ok = report.errors.length === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'OK     ' : 'ERRORS '} ${slug}: words ${report.words_before}->${report.words_after}, sources ${report.sources.join(',')}, articles ${report.article_links.length}, figures ${report.figures}`);
  for (const er of report.errors) console.log(`    error: ${er}`);
  for (const w of report.warnings) console.log(`    warn:  ${w}`);
}
process.exit(failed ? 1 : 0);
