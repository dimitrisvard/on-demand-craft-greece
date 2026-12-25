// Limits of the website assistant (roadmap WP 3.2). The numbers are technical limits against abuse and cost, not
// business figures. The owner can change the caps and the pages on the dashboard (Agent switches, "Website assistant").
//
// Rules
//   - The caps fail closed: a value that is missing, null or no number is the default below, never "no cap".
//   - RESERVE_CENTS is the most one turn can cost: every part of the prompt is cut to a number of bytes and a token has
//     at least one byte, so the bytes are an upper bound of the tokens. rpc chat_turn_begin counts it before the call.

import { CAP_FIELD, FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { EMBED_MODEL, LLM_ROUTES } from '../agents/gateway';
import { costCents, embedCostUsd, llmCostUsd } from '../agents/prices';
import { PROMPTS, type PromptId } from '../agents/prompts/registry';
import type { PageKind } from '../site-index/pages';

export const CHAT_PROMPT: PromptId = 'chat.answer@v1';
/** Answers that are spoken (roadmap WP 5.1). It may write less than CHAT_PROMPT, so RESERVE_CENTS covers it. */
export const PHONE_PROMPT: PromptId = 'chat.phone@v1';

/** Characters of one visitor message. */
export const MESSAGE_MAX_CHARS = 800;
export const SESSION_MAX_MESSAGES = 20;
/** A conversation that was silent for this long is over. */
export const SESSION_MINUTES = 24 * 60;
/** Per network address and UTC day (a company often shares one address). */
export const IP_MAX_MESSAGES = 60;
export const IP_MAX_SESSIONS = 15;

export const DEFAULT_DAY_CENTS = 200;
export const DEFAULT_MONTH_CENTS = FLAG_REGISTRY['agent.chat'].cost.default_cap_cents;
/** Cosine similarity a section needs. NOT MEASURED: the index was empty when this was written; check it with real
 *  questions once the index is filled (setting min_score). */
export const DEFAULT_MIN_SCORE = 0.5;
export const TOP_K = 6;

/** UTF-8 bytes of each part of the user turn (after escaping). */
export const PAGES_MAX_BYTES = 16_000;
export const HISTORY_MAX_BYTES = 6_000;
export const QUESTION_MAX_BYTES = 4_000;
/** Everything that is sent, the system prompt and the message frame included; prompt.ts refuses a longer one. */
export const PROMPT_MAX_BYTES = 32_000;

const route = LLM_ROUTES.chat;
const turnUsd = (llmCostUsd(route.model, { input_tokens: PROMPT_MAX_BYTES, output_tokens: PROMPTS[CHAT_PROMPT].max_tokens, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }) ?? NaN)
  + (embedCostUsd(EMBED_MODEL, 2 * QUESTION_MAX_BYTES) ?? NaN);
/** NaN when a price is missing: every turn is then refused by rpc chat_turn_begin. */
export const RESERVE_CENTS = Number.isFinite(turnUsd) ? costCents(turnUsd) : NaN;

export type ChatPages = 'articles' | 'services' | 'all';

export interface ChatSettings {
  pages: ChatPages;
  day_cents: number;
  month_cents: number;
  min_score: number;
  /** Id of the consent text the owner approved; null = no contact step. */
  contact_text: string | null;
}

const amount = (v: unknown, fallback: number, max = Infinity): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : fallback);

export function chatSettings(value: Readonly<Record<string, unknown>>): ChatSettings {
  // An unknown value of `pages` must not open more pages than the owner chose.
  const pages = value.pages === undefined || value.pages === 'all' ? 'all' : value.pages === 'services' ? 'services' : 'articles';
  return {
    pages,
    day_cents: amount(value.max_cost_cents_per_day, DEFAULT_DAY_CENTS),
    month_cents: amount(value[CAP_FIELD], DEFAULT_MONTH_CENTS),
    min_score: amount(value.min_score, DEFAULT_MIN_SCORE, 1),
    contact_text: typeof value.contact_text === 'string' ? value.contact_text : null,
  };
}

const KINDS: Readonly<Record<Exclude<ChatPages, 'all'>, readonly PageKind[]>> = {
  articles: ['article'],
  services: ['service', 'service_sub', 'material'],
};

/** Whether the assistant answers on a page of this kind (null = the page is not in the index). */
export const answersOn = (pages: ChatPages, kind: string | null): boolean => pages === 'all' || (kind !== null && (KINDS[pages] as readonly string[]).includes(kind));
