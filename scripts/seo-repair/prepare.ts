// Writes the working files of one batch: for every article the pre-cleaned body (base.html) and its context
// (context.md: pool candidates of file 09, standards corrections of file 10, links already present), plus the
// catalogue of all English articles (catalog.md) used to choose internal links.
//   SEO_REPAIR_WORK=<dir> node prepare.ts <batch number>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { linkRefsOf } from '../../workers/shared/src/content/links';
import { MATERIAL_SLUGS } from '../../middleware/data/materialSlugs';
import { batches, batchName, loadInputs, preClean, TOPIC_CATEGORY, WORK, wordCount } from './lib';

const n = Number(process.argv[2]);
const inp = loadInputs();
const all = batches(inp);
if (!Number.isInteger(n) || n < 1 || n > all.length) throw new Error(`batch 1..${all.length}`);

const catalog = all.flat().map((r) => `| ${r.translation_id} | ${inp.articles02.get(r.slug)?.topic ?? ''} | ${r.title} | ${r.slug} |`);
writeFileSync(join(WORK, 'catalog.md'), `# English articles (translation_id | topic | title | slug)\n\nLink with <a data-link="article:TRANSLATION_ID">natural phrase</a>.\n\n${catalog.join('\n')}\n`);

const dir = join(WORK, batchName(n));
const list: string[] = [];
for (const r of all[n - 1]) {
  const d = join(dir, r.slug);
  mkdirSync(d, { recursive: true });
  const pc = preClean(r.content, inp);
  writeFileSync(join(d, 'base.html'), pc.html);
  const a02 = inp.articles02.get(r.slug) ?? {};
  const l09 = inp.links09.get(r.slug) ?? {};
  const cand = (id: string) => {
    const p = inp.pool.find((x) => x.id === id);
    return p ? `- \`${p.id}\` (${p.status}) ${p.publisher}: ${p.title} <${p.url}> supports: ${(p.supports ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)}` : `- \`${id}\` NOT IN POOL`;
  };
  const refs = linkRefsOf(pc.html).map((x) => JSON.stringify(x));
  const corr = (inp.corrections10.get(r.slug) ?? []).map((c) => `- ${c.standard_in_text} (${c.mentions}x): ${c.problem}. ${c.detail} Link instead: ${c.link_instead}`);
  const md = `# ${r.title}

- slug: ${r.slug}
- translation_id: ${r.translation_id}
- topic: ${a02.topic} -> topic page data-link="page:blog/category/${TOPIC_CATEGORY[a02.topic ?? ''] ?? '?'}"
- words now: ${wordCount(pc.html)} (before pre-clean ${wordCount(r.content)})
- current meta_title: ${r.meta_title}
- current meta_description: ${r.meta_description}
- current excerpt: ${r.excerpt}
- pre-clean removed ${pc.removedParagraphs} sales paragraph(s) and unlinked ${pc.unlinkedServiceLinks} "manufacturing services" link(s) (the words are still in the text: rewrite or delete them)
- audit issues: ${a02.issues ?? ''}
- standards named without a link (file 02): ${a02.standards_named_unlinked ?? ''}

## Outbound source candidates (file 09, confidence ${l09.confidence ?? 'n/a'})
link_1: ${l09.link_1_pool_id ? cand(l09.link_1_pool_id) + ` (why: ${l09.link_1_why})` : 'none'}
link_2: ${l09.link_2_pool_id ? cand(l09.link_2_pool_id) + ` (why: ${l09.link_2_why})` : 'none'}
backups:
${(l09.backup_pool_ids ?? '').split(/\s+/).filter(Boolean).map(cand).join('\n') || '- none'}
${l09.if_none_look_for ? `if none fits, look for: ${l09.if_none_look_for}` : ''}

## Standards corrections (file 10)
${corr.join('\n') || '- none listed'}

## Links already in the body (references)
${refs.join('\n') || '- none'}

## Material pages (data-link="material:SLUG")
${MATERIAL_SLUGS.join(', ')}
`;
  writeFileSync(join(d, 'context.md'), md);
  list.push(r.slug);
}
writeFileSync(join(dir, 'slugs.txt'), list.join('\n') + '\n');
console.log(`${batchName(n)}: ${list.length} articles -> ${dir}`);
