// Repair of stored meta titles, meta descriptions and excerpts (SEO work order 2026-12-15, Phase 4.1 to 4.3, R4).
// Runs in the nightly content-links workflow after the link pass, a capped number of rows per night, until every
// published article meets the rules.
//
//   metaRepairPlan(row)        what is wrong and what a rule can fix without a model:
//                              title over 60 without an ellipsis -> the topic without " | Microns Hub" when it fits;
//                              a cut title -> the article's own H1 (+ suffix when it fits) when the H1 fits;
//                              anything else (an H1 over 60, a cut or out-of-range description or excerpt) -> model
//   metaRepairCandidates(db)   ids of published rows that fail a rule, English first (one paged read, no bodies)
//   repairMetaRows(db, ids, o) for each row: the rule values, then at most META_REPAIR_ATTEMPTS calls of
//                              content_daily.meta_repair@v1 for what is still wrong; every value is checked by
//                              meta-rules.ts and never cut. The previous value of each changed field goes to
//                              article_revisions (change set o.changeSet), then one guarded update per row.
//
// Rules
//   - A value the model could not bring into range is left as it was (counted in still_bad); the next night retries.
//   - o.write false: counts only, no model call and no write (dry run).

import type { Db, Filter } from '../db/postgrest';
import { BRAND_NAME } from './generate-prompt';
import { LANGUAGE_NAMES } from './languages';
import { fitMetaTitle, metaDescriptionOk, META_TITLE_MAX } from './meta-rules';
import { forEachPage } from './paged';
import metaRepairTemplate from './prompts/meta_repair.v1.md';
import { renderTemplate } from './template';

export const META_REPAIR_PROMPT_ID = 'content_daily.meta_repair@v1';
export const META_REPAIR_ATTEMPTS = 2;
/** Rows per workflow step and per night. */
export const META_REPAIR_CHUNK = 20;
export const META_REPAIR_MAX_PER_RUN = 900;
const OPENING_CHARS = 1200;
const ELLIPSIS = /\.\.\.|…/;

export interface MetaRow extends Record<string, unknown> {
  id: string;
  language: string;
  slug: string;
  title: string | null;
  meta_title: string | null;
  meta_description: string | null;
  excerpt: string | null;
  updated_at?: string | null;
  content?: string | null;
}

export function titleOk(t: string | null | undefined): boolean {
  const v = (t ?? '').trim();
  return v.length > 0 && v.length <= META_TITLE_MAX && !ELLIPSIS.test(v);
}

export interface MetaPlan {
  /** Title fixed by rule (null: no rule applies or the title is fine). */
  ruleTitle: string | null;
  needTitle: boolean;
  needDescription: boolean;
  needExcerpt: boolean;
}

export function metaRepairPlan(r: MetaRow): MetaPlan {
  let ruleTitle: string | null = null;
  let needTitle = false;
  if (!titleOk(r.meta_title)) {
    ruleTitle = r.meta_title && !ELLIPSIS.test(r.meta_title) ? fitMetaTitle(r.meta_title) : null;
    if (!ruleTitle && r.title) ruleTitle = fitMetaTitle(r.title);
    needTitle = !ruleTitle;
  }
  return {
    ruleTitle,
    needTitle,
    needDescription: !metaDescriptionOk(r.meta_description ?? ''),
    needExcerpt: !metaDescriptionOk(r.excerpt ?? ''),
  };
}

const needsWork = (p: MetaPlan) => !!p.ruleTitle || p.needTitle || p.needDescription || p.needExcerpt;

/** Ids of published rows failing a rule; English first, then by language and id. */
export async function metaRepairCandidates(db: Db): Promise<{ ids: string[]; byRule: number; byModel: number }> {
  const rows: Array<{ id: string; language: string; model: boolean }> = [];
  await forEachPage<MetaRow>(db, 'articles', { columns: 'id,language,slug,title,meta_title,meta_description,excerpt', filters: [['status', 'eq', 'published']] }, (page) => {
    for (const r of page) {
      const p = metaRepairPlan(r);
      if (needsWork(p)) rows.push({ id: r.id, language: r.language, model: p.needTitle || p.needDescription || p.needExcerpt });
    }
  });
  rows.sort((a, b) => (a.language === 'en' ? -1 : 0) - (b.language === 'en' ? -1 : 0) || a.language.localeCompare(b.language) || a.id.localeCompare(b.id));
  return { ids: rows.map((r) => r.id), byRule: rows.filter((r) => !r.model).length, byModel: rows.filter((r) => r.model).length };
}

function plainOpening(html: string): string {
  return html
    .replace(/<table[\s\S]*?<\/table>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, OPENING_CHARS);
}

export function renderMetaRepairPrompt(r: MetaRow): string {
  const langName = r.language === 'en' ? 'English' : (LANGUAGE_NAMES as Record<string, string>)[r.language] ?? r.language;
  return renderTemplate(metaRepairTemplate, {
    langName,
    title: (r.title ?? '').trim(),
    opening: plainOpening(r.content ?? ''),
    metaTitle: r.meta_title ?? '',
    metaDescription: r.meta_description ?? '',
    excerpt: r.excerpt ?? '',
    titleBudget: String(META_TITLE_MAX),
  });
}

function between(text: string, a: string, b: string): string {
  const i = text.indexOf(a);
  if (i < 0) return '';
  const j = text.indexOf(b, i + a.length);
  return text.slice(i + a.length, j < 0 ? undefined : j).trim();
}

export function parseMetaRepair(text: string): { title: string; description: string; excerpt: string } {
  const clean = (s: string) => s.replace(/^\[|\]$/g, '').replace(/\s+/g, ' ').trim();
  return {
    title: clean(between(text, '===META_TITLE===', '===META_DESCRIPTION===')),
    description: clean(between(text, '===META_DESCRIPTION===', '===EXCERPT===')),
    excerpt: clean(between(text, '===EXCERPT===', '===END===')),
  };
}

export interface MetaRepairReport {
  rows: number;
  changed: number;
  written: number;
  skipped: number;
  by_rule: number;
  model_calls: number;
  still_bad: number;
  fields: { meta_title: number; meta_description: number; excerpt: number };
  failures: string[];
}

export const emptyMetaReport = (): MetaRepairReport => ({ rows: 0, changed: 0, written: 0, skipped: 0, by_rule: 0, model_calls: 0, still_bad: 0, fields: { meta_title: 0, meta_description: 0, excerpt: 0 }, failures: [] });

export function addMetaReports(a: MetaRepairReport, b: MetaRepairReport): MetaRepairReport {
  return {
    rows: a.rows + b.rows,
    changed: a.changed + b.changed,
    written: a.written + b.written,
    skipped: a.skipped + b.skipped,
    by_rule: a.by_rule + b.by_rule,
    model_calls: a.model_calls + b.model_calls,
    still_bad: a.still_bad + b.still_bad,
    fields: {
      meta_title: a.fields.meta_title + b.fields.meta_title,
      meta_description: a.fields.meta_description + b.fields.meta_description,
      excerpt: a.fields.excerpt + b.fields.excerpt,
    },
    failures: [...a.failures, ...b.failures].slice(0, 20),
  };
}

export interface MetaRepairOptions {
  write: boolean;
  changeSet: string;
  /** Rule fixes only, no model call (monthly AI cost cap); rows that need the model wait for a later night. */
  rulesOnly?: boolean;
  /** One model call (the Gemini chain); returns the answer text. */
  call(prompt: string, row: MetaRow): Promise<string>;
}

type Fields = { meta_title?: string; meta_description?: string; excerpt?: string };

/** The repaired fields of one row (only those that change). */
export async function repairOne(r: MetaRow, o: Pick<MetaRepairOptions, 'call' | 'rulesOnly'>, report: MetaRepairReport): Promise<Fields> {
  const plan = metaRepairPlan(r);
  const out: Fields = {};
  if (plan.ruleTitle) {
    out.meta_title = plan.ruleTitle;
    report.by_rule++;
  }
  let needTitle = plan.needTitle;
  let needDescription = plan.needDescription;
  let needExcerpt = plan.needExcerpt;
  for (let attempt = 0; !o.rulesOnly && attempt < META_REPAIR_ATTEMPTS && (needTitle || needDescription || needExcerpt); attempt++) {
    let text: string;
    try {
      report.model_calls++;
      text = await o.call(renderMetaRepairPrompt(r), r);
    } catch (e) {
      report.failures.push(`${r.language}/${r.slug}: ${e instanceof Error ? e.name : 'error'}`);
      break;
    }
    const a = parseMetaRepair(text);
    if (needTitle) {
      const t = fitMetaTitle(a.title, BRAND_NAME);
      if (t) {
        out.meta_title = t;
        needTitle = false;
      }
    }
    if (needDescription && metaDescriptionOk(a.description)) {
      out.meta_description = a.description;
      needDescription = false;
    }
    if (needExcerpt && metaDescriptionOk(a.excerpt)) {
      out.excerpt = a.excerpt;
      needExcerpt = false;
    }
  }
  if (needTitle || needDescription || needExcerpt) report.still_bad++;
  for (const k of Object.keys(out) as Array<keyof Fields>) if (out[k] === (r[k] ?? '')) delete out[k];
  return out;
}

/** Repairs the given rows (published only); see the top of the file. */
export async function repairMetaRows(db: Db, ids: readonly string[], o: MetaRepairOptions): Promise<MetaRepairReport> {
  const report = emptyMetaReport();
  if (ids.length === 0) return report;
  const rows = await db.select<MetaRow>('articles', {
    columns: 'id,language,slug,title,meta_title,meta_description,excerpt,content,updated_at',
    filters: [['id', 'in', ids as string[]], ['status', 'eq', 'published']],
  });
  for (const r of rows) {
    report.rows++;
    if (!o.write) {
      const p = metaRepairPlan(r);
      if (needsWork(p)) report.changed++;
      if (p.ruleTitle) report.by_rule++;
      continue;
    }
    const fields = await repairOne(r, o, report);
    const keys = Object.keys(fields) as Array<keyof Fields>;
    if (keys.length === 0) continue;
    report.changed++;
    for (const k of keys) {
      report.fields[k]++;
      await db.insert('article_revisions', { article_id: r.id, language: r.language, field: k, old_value: r[k] ?? '', change_set: o.changeSet }, { onConflict: ['article_id', 'field', 'change_set'], ignoreDuplicates: true });
    }
    const byId: Filter = ['id', 'eq', r.id];
    const filters: readonly [Filter, ...Filter[]] = typeof r.updated_at === 'string' && r.updated_at ? [byId, ['updated_at', 'eq', r.updated_at]] : [byId];
    const done = await db.update('articles', fields, { filters, returning: 'id' });
    if (done.length === 1) report.written++;
    else report.skipped++;
  }
  return report;
}
