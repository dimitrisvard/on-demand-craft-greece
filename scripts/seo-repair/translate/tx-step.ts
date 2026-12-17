// One translation (English article -> one language) through the pipeline's translateToLanguage(), answered from files.
//
//   SEO_REPAIR_WORK=<dir> node tx-step.ts <lang> <translation_id>
//
// Exit codes and the line printed last:
//   0  DONE <result file>                      finished; every check passed
//   3  ANSWER <kind> <prompt file> <answer file>  a prompt has no answer yet: write the answer file, run again
//   2  FIX <answer file> + one line per problem   the answer breaks a rule: edit the answer file, run again
//   4  PROBLEMS <result file> + one line each      finished, but a check of the result failed
//   1  error (bad arguments, unknown article)
//
// An answer is checked before the pipeline uses it, so the pipeline never needs its "broken link tag" repeat call
// or its meta repair calls: the main answer must keep every <lN> tag, placeholder and block tag of the English text,
// its meta title must fit the rule and its meta description must be 130 to 160 characters.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checkLinkTokens, describeTokenErrors, hideLinks } from '../../../workers/shared/src/content/link-tokens';
import { hideSvgs, translateToLanguage } from '../../../workers/ops/src/content/translate';
import { fitMetaTitle, metaDescriptionOk } from '../../../workers/ops/src/content/meta-rules';
import { LANGUAGE_NAMES, TARGET_LANGS } from '../../../workers/ops/src/content/languages';
import { loadInputs } from '../lib';
import { TX, countTags, englishWordCount, hash, loadTr, textOnly, type TxResult } from './tx-lib';

const [lang, tid] = process.argv.slice(2) as [string, string];
if (!(TARGET_LANGS as readonly string[]).includes(lang) || !tid) {
  console.log('usage: tx-step.ts <lang> <translation_id>');
  process.exit(1);
}
const langName = LANGUAGE_NAMES[lang as keyof typeof LANGUAGE_NAMES];
const inp = loadInputs();
const master = inp.en.find((r) => r.translation_id === tid);
if (!master) {
  console.log(`unknown translation_id ${tid}`);
  process.exit(1);
}
const existing = loadTr().find((r) => r.translation_id === tid && r.language === lang) ?? null;
const BRAND = 'Microns Hub';
const longLang = ['hu', 'fi', 'cs', 'pl'].includes(lang);

// The text the main prompt carries (the same steps as translateToLanguage step 1).
const svg = hideSvgs(master.content);
let forModel = svg.html;
const tables = [...svg.html.matchAll(/<table[^>]*>[\s\S]*?<\/table>/gi)];
for (let i = tables.length - 1, n = 0; i >= 0; i--, n++) {
  const m = tables[i];
  forModel = forModel.slice(0, m.index) + `<!--TABLE_${n}-->` + forModel.slice(m.index! + m[0].length);
}
const hidden = hideLinks(forModel);
const placeholders = [...hidden.html.matchAll(/<!--(?:TABLE|SVG)_\d+-->/g)].map((m) => m[0]);
const BLOCK_TAGS = ['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'figure', 'figcaption', 'blockquote'];

function between(text: string, a: string, b: string): string | null {
  const i = text.indexOf(a);
  if (i < 0) return null;
  const j = text.indexOf(b, i + a.length);
  if (j < 0) return null;
  return text.slice(i + a.length, j).trim();
}

const digits = (t: string) => (t.match(/\d+(?:[.,  ]\d+)*/g) ?? []).map((d) => d.replace(/[.,  ]/g, ''));

function checkMain(answer: string): string[] {
  const p: string[] = [];
  const order = ['===TITLE===', '===SLUG===', '===CONTENT===', '===EXCERPT===', '===META_TITLE===', '===META_DESCRIPTION===', '===END==='];
  let at = -1;
  for (const d of order) {
    const i = answer.indexOf(d, at + 1);
    if (i < 0) p.push(`delimiter ${d} missing or out of order`);
    else at = i;
  }
  if (p.length) return p;
  const title = between(answer, '===TITLE===', '===SLUG===')!;
  const slug = between(answer, '===SLUG===', '===CONTENT===')!;
  const content = between(answer, '===CONTENT===', '===EXCERPT===')!;
  const excerpt = between(answer, '===EXCERPT===', '===META_TITLE===')!;
  const metaTitle = between(answer, '===META_TITLE===', '===META_DESCRIPTION===')!;
  const metaDescription = between(answer, '===META_DESCRIPTION===', '===END===')!;
  if (!title || title === master.title) p.push('title missing or still English');
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) p.push('slug must be lowercase ASCII words joined by hyphens (no accents)');
  if (!excerpt) p.push('excerpt missing');
  if (fitMetaTitle(metaTitle) === null) p.push(`meta title (${[...metaTitle].length} characters) breaks the rule: at most 60 characters in total, "<topic> | ${BRAND}" or the topic alone, no ellipsis`);
  if (!metaDescriptionOk(metaDescription)) p.push(`meta description is ${metaDescription.length} characters: it must be 130 to 160 (aim for 140 to 155), one or two full sentences ending with a full stop, no ellipsis`);
  const tokenErrors = checkLinkTokens(content, hidden);
  if (tokenErrors.length) p.push(`link tags: ${describeTokenErrors(tokenErrors).replace(/\n/g, '; ')}`);
  for (const ph of placeholders) {
    const n = content.split(ph).length - 1;
    if (n !== 1) p.push(`placeholder ${ph} appears ${n} times (must be exactly once, unchanged)`);
  }
  for (const t of BLOCK_TAGS) {
    const want = countTags(hidden.html, t);
    const got = countTags(content, t);
    if (want !== got) p.push(`<${t}> elements: ${got}, the English text has ${want} (keep every block tag; do not merge or split paragraphs or list items)`);
  }
  const brandWant = master.content.split(BRAND).length - 1;
  const brandGot = content.split(BRAND).length - 1;
  if (brandGot < brandWant) p.push(`"${BRAND}" appears ${brandGot} times, the English text ${brandWant} times (keep the name as written)`);
  const enText = textOnly(hidden.html);
  const trText = textOnly(content);
  const ratio = trText.length / Math.max(1, enText.length);
  if (ratio < (longLang ? 0.75 : 0.8)) p.push(`translated text is ${Math.round(ratio * 100)}% of the English length: something was left out (translate every sentence)`);
  const en = englishWordCount(trText);
  if (en > 3) p.push(`${en} English function words (the, which, with, ...) remain in the text: translate every sentence into ${langName}`);
  const have = new Map<string, number>();
  for (const d of digits(trText)) have.set(d, (have.get(d) ?? 0) + 1);
  const missing: string[] = [];
  for (const d of digits(enText)) {
    const n = have.get(d) ?? 0;
    if (n > 0) have.set(d, n - 1);
    else missing.push(d);
  }
  if (missing.length > 3) p.push(`numbers of the English text missing in the translation (digits only, separators ignored): ${missing.slice(0, 12).join(', ')}`);
  return p;
}

function checkTable(answer: string, prompt: string): string[] {
  const want = Number(/\((\d+) cells total\)/.exec(prompt)?.[1] ?? NaN);
  const cells = answer.split('\n---CELL---\n');
  const p: string[] = [];
  if (cells.length !== want) p.push(`${cells.length} cells, the prompt has ${want}: write exactly ${want} cells, each separated by a line that holds only ---CELL---`);
  if (cells.some((c) => !c.trim())) p.push('a cell is empty');
  if (/<[a-z/][^>]*>/i.test(answer)) p.push('no HTML in table cells');
  return p;
}

function checkMeta(answer: string): string[] {
  const t = between(answer, '===META_TITLE===', '===META_DESCRIPTION===');
  const d = between(answer, '===META_DESCRIPTION===', '===END===');
  const p: string[] = [];
  if (t === null || d === null) return ['delimiters ===META_TITLE===, ===META_DESCRIPTION===, ===END=== missing'];
  if (fitMetaTitle(t) === null) p.push(`meta title (${[...t].length} characters) breaks the rule`);
  if (!metaDescriptionOk(d)) p.push(`meta description is ${d.length} characters (130 to 160, full stop at the end)`);
  return p;
}

const dirOf = (kind: 'prm' | 'ans') => join(TX, kind, lang, tid);

async function call(prompt: string, kind: 'main' | 'table' | 'meta'): Promise<string> {
  const h = hash(prompt);
  const ans = join(dirOf('ans'), `${h}.txt`);
  const prm = join(dirOf('prm'), `${h}.${kind}.txt`);
  if (!existsSync(ans)) {
    mkdirSync(dirname(prm), { recursive: true });
    mkdirSync(dirname(ans), { recursive: true });
    writeFileSync(prm, prompt);
    console.log(`ANSWER ${kind} ${prm} ${ans}`);
    process.exit(3);
  }
  const text = readFileSync(ans, 'utf8');
  const problems = kind === 'main' ? checkMain(text) : kind === 'table' ? checkTable(text, prompt) : checkMeta(text);
  if (problems.length) {
    console.log(`FIX ${ans}`);
    for (const x of problems) console.log(`- ${x}`);
    process.exit(2);
  }
  return text;
}

const t = await translateToLanguage(
  { title: master.title, content: master.content, excerpt: master.excerpt || '', metaTitle: master.meta_title || master.title, metaDescription: master.meta_description || '' },
  langName,
  lang,
  { call, now: () => 0, sleep: async () => {}, links: { ctx: inp.ctx, index: inp.aindex } },
);

const problems: string[] = [];
for (const n of t.notes) if (!/^links_unresolved:/.test(n) && n !== 'links_retried') problems.push(`pipeline note ${n}`);
if (t.tablesTranslated === false) problems.push('tables were not translated');
const linksWant = (master.content.match(/data-link="/g) ?? []).length;
const linksGot = (t.content.match(/data-link="/g) ?? []).length;
if (linksGot !== linksWant) problems.push(`data-link references: ${linksGot}, English ${linksWant}`);
for (const tag of ['table', 'svg', 'figure']) if (countTags(t.content, tag) !== countTags(master.content, tag)) problems.push(`<${tag}> count differs from English`);
const slug = existing ? existing.slug : t.slug;
if (!existing && inp.index.some((r) => r.language === lang && r.slug === slug && r.translation_id !== tid)) problems.push(`slug "${slug}" is taken in ${lang}: change the ===SLUG=== line of the main answer`);

const res: TxResult = {
  translation_id: tid,
  language: lang,
  en_slug: master.slug,
  mode: existing ? 'update' : 'insert',
  row_id: existing?.id ?? null,
  updated_at: existing?.updated_at ?? null,
  title: t.title,
  slug,
  content: t.content,
  excerpt: t.excerpt,
  meta_title: t.metaTitle,
  meta_description: t.metaDescription,
  tables_translated: t.tablesTranslated,
  notes: t.notes,
  problems,
};
const out = join(TX, 'res', lang, `${tid}.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(res, null, 1));
if (problems.length) {
  console.log(`PROBLEMS ${out}`);
  for (const x of problems) console.log(`- ${x}`);
  process.exit(4);
}
console.log(`DONE ${out}`);
