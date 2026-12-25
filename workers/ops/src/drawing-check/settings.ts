// Limits of the free drawing check (roadmap WP 10.1): technical limits against abuse and cost, not business figures. The
// owner changes the first three on the dashboard (Agent switches, "Free drawing check").
//
// Rules
//   - The limits fail closed: a value that is missing, null or no number is the default below, never "no limit".
//   - RESERVE_CENTS is the most one check is planned to cost, with every repeat the reading service may make (src/ports/llm.ts);
//     rpc drawing_check_begin counts it before the call and the real cost replaces it. UNANSWERED_CENTS is the most one
//     single call can cost: booked for a call that got no answer. A page is billed as one picture (at most PAGE_TOKENS visual tokens, platform.claude.com/docs/en/
//     build-with-claude/vision, read 2026-12-25) plus its text; the text is counted before the call (./pdf-text-size.ts).

import { CHECK_MAX_PAGES } from '../../../shared/src/business/drawing-check';
import { CAP_FIELD, FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { LLM_ROUTES } from '../agents/gateway';
import { costCents, llmCostUsd } from '../agents/prices';
import { PROMPTS, type PromptId } from '../agents/prompts/registry';
import { MAX_CALLS, MAX_TOKENS_CAP } from '../ports/llm';

export const CHECK_FLAG = 'site.drawing_check' as const;
export const CHECK_AGENT = 'drawing_check' as const;
export const CHECK_PROMPT: PromptId = 'drawing_check.read@v1';

export const DEFAULT_IP_DAY = 5;
export const DEFAULT_DAY = 100;
export const DEFAULT_MONTH_CENTS = FLAG_REGISTRY[CHECK_FLAG].cost.default_cap_cents;

const PAGE_TOKENS = 4_784;
/** Bytes of text in the drawing; a token has at least one byte. A full drawing sheet has a few thousand. */
export const TEXT_MAX_BYTES = 40_000;
/** The prompt, the schema and the frame of the message, rounded up. */
const FRAME_TOKENS = 8_000;

const FIRST_OUTPUT = PROMPTS[CHECK_PROMPT].max_tokens;
/** A repeat may write twice as much. */
const REPEAT_OUTPUT = Math.min(2 * FIRST_OUTPUT, MAX_TOKENS_CAP);
/** NaN when a price is missing: every check is then refused by rpc drawing_check_begin. */
const callCents = (output_tokens: number): number => {
  const usd = llmCostUsd(LLM_ROUTES.extract.model, {
    input_tokens: CHECK_MAX_PAGES * PAGE_TOKENS + TEXT_MAX_BYTES, cache_creation_input_tokens: FRAME_TOKENS, cache_read_input_tokens: 0, output_tokens,
  });
  return usd === null ? NaN : costCents(usd);
};
export const UNANSWERED_CENTS = callCents(REPEAT_OUTPUT);
export const RESERVE_CENTS = callCents(FIRST_OUTPUT) + (MAX_CALLS - 1) * UNANSWERED_CENTS;

export interface CheckSettings {
  ip_day: number;
  day: number;
  month_cents: number;
}

const amount = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);

export function checkSettings(value: Readonly<Record<string, unknown>>): CheckSettings {
  return {
    ip_day: amount(value.max_checks_per_ip_day, DEFAULT_IP_DAY),
    day: amount(value.max_checks_per_day, DEFAULT_DAY),
    month_cents: amount(value[CAP_FIELD], DEFAULT_MONTH_CENTS),
  };
}
