// Translations of the repaired English articles without the Gemini route (SEO work order 2026-12-15, Phase 8; the AI
// Gateway answered every call with 402 from 12 Dec). The pipeline's own translateToLanguage()
// (workers/ops/src/content/translate.ts, prompts content_daily.translate@v2, translate_meta@v1, translate_table@v1)
// runs unchanged; only its model call is replaced: every prompt is answered by a translator agent in a file, keyed by
// the hash of the prompt. A run that meets a prompt without an answer writes the prompt and stops; the agent answers
// it and runs again. Everything after the model (token checks, link tags back, meta rules, tables, figures, the link
// pass for the language) is the pipeline's code.
//
// Files under $SEO_REPAIR_WORK/tx/:
//   tr.json                        the existing translation rows of the repaired articles (tx-fetch.ts)
//   prm/<lang>/<tid>/<hash>.<kind>.txt   a prompt waiting for its answer
//   ans/<lang>/<tid>/<hash>.txt          its answer (written by the agent)
//   res/<lang>/<tid>.json                the finished translation with the checks (tx-step.ts)

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WORK } from '../lib';

export const TX = join(WORK, 'tx');

export interface TrRow {
  id: string;
  translation_id: string;
  language: string;
  slug: string;
  title: string;
  content: string | null;
  excerpt: string | null;
  meta_title: string | null;
  meta_description: string | null;
  updated_at: string;
  status: string;
}

export interface TxResult {
  translation_id: string;
  language: string;
  en_slug: string;
  /** update: the row exists (retranslation in place, slug kept); insert: a new language version. */
  mode: 'update' | 'insert';
  row_id: string | null;
  updated_at: string | null;
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  meta_title: string;
  meta_description: string;
  tables_translated: boolean | null;
  notes: string[];
  problems: string[];
}

export const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 20);

export function loadTr(): TrRow[] {
  const p = join(TX, 'tr.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as TrRow[]) : [];
}

export const textOnly = (html: string) => html.replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

export function countTags(html: string, tag: string): number {
  return (html.match(new RegExp(`<${tag}\\b`, 'gi')) ?? []).length;
}

/** English function words that do not occur as words in the 13 target languages (a residue check). */
const EN_WORDS = /\b(the|which|with|should|because|between|without|these|those|would)\b/gi;
export function englishWordCount(text: string): number {
  return (text.match(EN_WORDS) ?? []).length;
}
