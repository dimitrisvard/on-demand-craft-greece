// The knowledge part of the assistants (roadmap WP 3.2): a question in, checked sentences out. The website chat
// (turn.ts) and the phone (src/phone/, WP 5.1) use the same function.
//
//   answerQuestion(deps, q)   async generator: yields { text, fixed? } pieces in the order they are shown or spoken and
//                             returns { outcome, text, sources, usage, ... }
//
// Order of an answer: the AI disclosure (q.first), the checked sentences of the model, the fixed sentences the topic
// needs, and last the closing line. Sources are in the result, at least one always.
//
// Rules
//   - Nothing the model writes is yielded before output-filter.ts has passed the whole sentence.
//   - A page is named as a source only when a sentence that was shown cites it.
//   - No fitting section: no model call, a fixed answer. The model answers NO_ANSWER: the same.
//   - The function reads the search index and nothing else. It gets no customer, order, price or other conversation,
//     and what it returns changes nothing: whoever acts on a conversation does so in code of its own.
//   - The caller owns the money: it reserves and records the cost (turn.ts shows how) and checks its flag.
//   - A failure of the search or the model does not throw: outcome 'failed', costKnown false.

import { localizedPath } from '../../../../middleware/slugs';
import { loadTextPrompt, registerPromptSource } from '../agents/prompts/registry';
import answerPrompt from '../agents/prompts/chat/answer.v1.md';
import phonePrompt from '../agents/prompts/chat/phone.v1.md';
import { addUsage, EMPTY_USAGE, type UsageAcc } from '../agents/runs';
import type { Db } from '../db/postgrest';
import type { EmbedPort, LlmMeta } from '../ports/index';
import { searchSite } from '../site-index/search';
import type { SiteHit, SiteVectors } from '../site-index/vectors';
import type { ChatModel } from './model';
import { checkSentence, citationsOf, cleanSentence, normalise, SentenceStream, topicsOf, withoutCitations, type DropReason, type Topic } from './output-filter';
import { assertPromptSize, clip, pagesOf, userTurn, type HistoryMessage } from './prompt';
import { CHAT_PROMPT, PHONE_PROMPT, QUESTION_MAX_BYTES, TOP_K } from './settings';
import { fixedText, siteLang, type AssistantLang, type FixedText } from './texts';

registerPromptSource(CHAT_PROMPT, answerPrompt, null);
registerPromptSource(PHONE_PROMPT, phonePrompt, null);

export interface AnswerDeps {
  db: Db;
  embed: EmbedPort;
  vectors: SiteVectors;
  model: ChatModel;
}

export interface Question {
  /** Personal data already taken out (redact.ts). */
  question: string;
  /** 'el' only for the phone: the website has no Greek pages, so the search falls back to the English ones. */
  lang: AssistantLang;
  /** Path of the page the visitor is on; must start with '/'. */
  page?: string;
  /** Earlier messages, oldest first. */
  history?: readonly HistoryMessage[];
  /** First answer of the conversation: it starts with the AI disclosure. */
  first: boolean;
  minScore: number;
  /** 'phone': the prompt for spoken answers, no [n] marks and no closing line about an upload. */
  style?: 'page' | 'phone';
  meta: Omit<LlmMeta, 'step'>;
}

export interface Source {
  n: number;
  title: string;
  /** Path on the website. */
  url: string;
}

export type Outcome = 'answered' | 'no_answer' | 'filtered' | 'refused' | 'failed';

export interface AnswerPiece {
  text: string;
  /** Set for the sentences of texts.ts. */
  fixed?: FixedText;
}

export interface AnswerResult {
  outcome: Outcome;
  /** Everything that was yielded. */
  text: string;
  sources: Source[];
  /** Dropped sentences per reason (numbers only: the sentences themselves are kept nowhere). */
  dropped: Partial<Record<DropReason, number>>;
  usage: UsageAcc;
  /** false: a call failed on the way and may have cost more than `usage` says. */
  costKnown: boolean;
}

/** A short follow-up ("and in steel?") is searched together with the question before it. */
const FOLLOW_UP_CHARS = 40;

export async function* answerQuestion(d: AnswerDeps, q: Question): AsyncGenerator<AnswerPiece, AnswerResult> {
  let usage: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  let costKnown = true;
  const shown: string[] = [];
  const dropped: Partial<Record<DropReason, number>> = {};
  const cited = new Set<number>();
  const topics = topicsOf(q.question);
  const promptId = q.style === 'phone' ? PHONE_PROMPT : CHAT_PROMPT;
  const piece = (text: string, fixed?: FixedText): AnswerPiece => {
    shown.push(text);
    return fixed ? { text, fixed } : { text };
  };
  const fixed = (key: FixedText): AnswerPiece => piece(fixedText(q.lang, key), key);

  if (q.first) yield fixed('disclosure');

  let hits: SiteHit[] = [];
  let pages: ReturnType<typeof pagesOf>['pages'] = [];
  let outcome: Outcome = 'no_answer';
  let answered = 0;
  try {
    const last = [...(q.history ?? [])].reverse().find((m) => m.role === 'user')?.content;
    const search = q.question.length < FOLLOW_UP_CHARS && last ? `${last}\n${q.question}` : q.question;
    costKnown = false;
    const found = await searchSite(d, { question: clip(search, QUESTION_MAX_BYTES), lang: q.lang, page: q.page?.startsWith('/') ? q.page : undefined, topK: TOP_K, minScore: q.minScore }, { ...q.meta, step: 'search' });
    usage = addUsage(usage, found.usage, 'search');
    costKnown = true;
    hits = found.hits;

    if (hits.length > 0) {
      const context = pagesOf(hits);
      pages = context.pages;
      const prompt = await loadTextPrompt(promptId);
      const user = userTurn({ block: context.block, history: q.history ?? [], question: q.question, lang: q.lang });
      assertPromptSize(prompt.system, user);
      costKnown = false;
      const stream = d.model({ prompt: promptId, system: prompt.system, user, maxTokens: prompt.entry.max_tokens, effort: prompt.entry.effort ?? 'low', meta: { ...q.meta, step: 'answer' } });
      const sentences = new SentenceStream();
      let previous = '';
      let refused = false;
      const check = (raw: string): AnswerPiece | null => {
        if (refused || normalise(raw) === '') return null;
        if (/^\W*NO_ANSWER\W*$/i.test(raw)) {
          refused = true;
          return null;
        }
        const reason = checkSentence(raw, { pages, previous, greek: q.lang === 'el' });
        previous = raw;
        if (reason) {
          dropped[reason] = (dropped[reason] ?? 0) + 1;
          return null;
        }
        // At least one: checkSentence() drops a sentence without a mark of a given page.
        const marks = citationsOf(raw).filter((n) => pages.some((p) => p.n === n));
        const clean = cleanSentence(raw);
        // A mark of a page that was not given is removed, so every [n] has its link.
        const text = q.style === 'phone' ? withoutCitations(clean) : clean.replace(/\s*\[\s*(\d{1,2})\s*\]/g, (m, n: string) => (marks.includes(Number(n)) ? m : ''));
        if (!/\p{L}/u.test(withoutCitations(text))) return null;
        for (const n of marks) cited.add(n);
        for (const t of topicsOf(text)) if (t === 'feasibility') topics.add(t);
        answered++;
        return piece(text);
      };
      let next = await stream.next();
      while (!next.done) {
        for (const raw of sentences.push(next.value)) {
          const ok = check(raw);
          if (ok) yield ok;
        }
        next = await stream.next();
      }
      usage = addUsage(usage, next.value.usage, 'answer');
      costKnown = true;
      const { stop } = next.value;
      for (const raw of stop === 'refusal' ? [] : sentences.end(stop !== 'max_tokens')) {
        const ok = check(raw);
        if (ok) yield ok;
      }
      const lost = Object.keys(dropped).length > 0;
      outcome = answered > 0 ? 'answered' : stop === 'refusal' ? 'refused' : lost ? 'filtered' : 'no_answer';
    }
  } catch {
    outcome = 'failed';
  }

  if (dropped.price || dropped.delivery) topics.add('price');
  if (dropped.certificate) topics.add('certificate');
  const lines: Array<[Topic, FixedText]> = [['price', 'no_price'], ['certificate', 'no_certificate']];
  const notes = lines.filter(([t]) => topics.has(t)).map(([, key]) => key);
  if (outcome === 'failed') yield fixed('unavailable');
  else {
    if (outcome !== 'answered' && notes.length === 0) yield fixed('no_answer');
    for (const key of notes) yield fixed(key);
    if (topics.has('feasibility')) yield fixed('engineer');
  }
  if (q.style !== 'phone') yield fixed('closing');

  const link = (p: { n: number; title: string; url: string }): Source => ({ n: p.n, title: p.title, url: p.url });
  let sources = pages.filter((p) => cited.has(p.n)).map(link);
  // Nothing was answered from a page: the way to the pages themselves.
  if (sources.length === 0) sources = [{ n: 1, title: 'Microns Hub', url: localizedPath(siteLang(q.lang), 'services-index') }];
  return { outcome, text: shown.join(' '), sources, dropped, usage, costKnown };
}
