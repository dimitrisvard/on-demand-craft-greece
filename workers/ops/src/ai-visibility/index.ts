// AI visibility (roadmap WP 9.3, flag agent.ai_visibility): does a model name Microns Hub when a buyer asks for a
// manufacturer? runAiVisibility() is the inline job 'ai-visibility' of the schedule, once a week before the weekly report:
//
//   questions.json x tries -> one model call each, a few at a time -> match.ts -> ai_visibility_answers -> one line in the report
//
// What it measures, and what not
//   - A plain answer without web search: what the model learned about us. It is not what ChatGPT, Google or another assistant
//     shows today, and it changes only when a new model is used. Every text about the figure says so.
//   - Answers vary. Each question is asked several times and the report shows a share, not a proof. The model, the date and
//     the number of tries are stored with every answer. A share is comparable only while model and questions stay the same:
//     change questions.json rarely, and give a changed question a new id.
//   - No web search: the provider's search tool costs 10 USD per 1,000 searches plus the tokens of the results (its
//     documentation, December 2026) and cannot be combined with the structured output of ports.llm. If it is added, its
//     answers need a mark of their own; never count them into the same share.
//
// Rules
//   - Neither a question nor the prompt names us or hints at us (a test reads both files).
//   - Bounded: MAX_CALLS calls a week, at most tries (1 to TRIES_MAX) per question; no new call once the month's cap is used up,
//     the cost of this run included, or RUN_MS after the start (a cron invocation ends after 15 minutes).
//   - The gateway must not cache: a cached answer would count as a second try. This repo switches no cache on.
//   - Answers are untrusted text. Rows hold yes or no, a place, cleaned names and a short excerpt (retention.ts clears it);
//     runs and logs hold counts and codes only.

import { isConfigMissing } from '../agents/config';
import { DEFAULT_TENANT_ID, readFlag, type AgentFlag } from '../agents/flags';
import { checkMonthlyCap, monthlyCapReached } from '../agents/monthly-cap';
import answerPrompt from '../agents/prompts/ai_visibility/answer.v1.md';
import answerSchema from '../agents/prompts/ai_visibility/answer.v1.schema.json';
import { loadPrompt, registerPromptSource, selectPrompt } from '../agents/prompts/registry';
import { addUsage, EMPTY_USAGE, MONTHLY_CAP, type UsageAcc } from '../agents/runs';
import { InlineResult } from '../cron/inline-result';
import type { OpsEnv } from '../env';
import type { JsonSchemaObject, LlmFailure, Ports } from '../ports/index';
import { readAnswer } from './match';
import questions from './questions.json';

registerPromptSource('ai_visibility.answer@v1', answerPrompt, answerSchema as Record<string, unknown>);

export const AI_VISIBILITY_AGENT = 'ai_visibility' as const;
export const AI_VISIBILITY_FLAG = 'agent.ai_visibility' as const;
export const ANSWERS_TABLE = 'ai_visibility_answers';

export interface Question {
  id: string;
  language: string;
  question: string;
}
export const QUESTIONS: readonly Question[] = questions;

export const TRIES_DEFAULT = 2;
export const TRIES_MAX = 5;
export const MAX_CALLS = 60;
const AT_A_TIME = 3;
export const RUN_MS = 8 * 60_000;
/** Failures that every further call would meet as well. */
const STOPS: ReadonlySet<LlmFailure['code']> = new Set<LlmFailure['code']>(['budget', 'provider_4xx']);

export function triesOf(value: AgentFlag['value']): number {
  const n = value.tries;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 ? Math.min(n, TRIES_MAX) : TRIES_DEFAULT;
}

/** Every question once, then every question again. A run that stops early lacks the last ones, so the report says how many
 *  answers were planned (digest/additions.ts). */
export function plan(list: readonly Question[], tries: number): Array<{ q: Question; try_no: number }> {
  return Array.from({ length: tries }, (_, i) => list.map((q) => ({ q, try_no: i + 1 }))).flat().slice(0, MAX_CALLS);
}

export async function runAiVisibility(env: OpsEnv, ports: Ports, o: { run_id: string; week: string }): Promise<InlineResult> {
  let usage: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  const end = (status: 'succeeded' | 'skipped' | 'failed', output: Record<string, unknown>, error?: string): InlineResult => new InlineResult({ status, output, ...(error ? { error } : {}) }, usage);
  const flag = await readFlag(env, AI_VISIBILITY_FLAG);
  if (!flag.enabled) return end('skipped', { result: 'flag_off' });
  if (await monthlyCapReached(env, ports, AI_VISIBILITY_FLAG, flag)) return end('skipped', { result: MONTHLY_CAP }, MONTHLY_CAP);

  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const started = ports.clock.now().getTime();
  const tries = triesOf(flag.value);
  const calls = plan(QUESTIONS, tries);
  const counts = { questions: QUESTIONS.length, tries, planned: calls.length, answers: 0, named: 0, failed: 0 };
  let stopped: string | null = null;
  try {
    const cap = await checkMonthlyCap(ports.db, AI_VISIBILITY_FLAG, flag, ports.clock.now(), tenant);
    const prompt = await loadPrompt(selectPrompt('ai_visibility.answer', flag));
    let lastCode: string | null = null;
    for (let i = 0; i < calls.length && !stopped; i += AT_A_TIME) {
      if (cap.cap_cents !== null && cap.spent_cents + usage.cost_usd * 100 >= cap.cap_cents) stopped = MONTHLY_CAP;
      else if (ports.clock.now().getTime() - started > RUN_MS) stopped = 'time';
      if (stopped) break;
      const batch = calls.slice(i, i + AT_A_TIME);
      const results = await Promise.all(batch.map(({ q }) => ports.llm.call<{ answer: string; companies: string[] }>({
        prompt: prompt.id,
        route: prompt.entry.route,
        system: prompt.system,
        user: [{ type: 'text', text: `<question>\n${q.question}\n</question>` }],
        schema: prompt.schema as unknown as JsonSchemaObject,
        maxTokens: prompt.entry.max_tokens,
        meta: { agent: AI_VISIBILITY_AGENT, run_id: o.run_id, tenant_id: tenant, step: 'answer' },
      })));
      // The cost first: a write that fails must not lose it.
      for (const r of results) if (r.usage) usage = addUsage(usage, r.usage, 'answer');
      const rows = results.flatMap((r, n) => {
        if (!r.ok) {
          counts.failed++;
          lastCode = `llm_${r.code}`;
          if (STOPS.has(r.code)) stopped = lastCode;
          return [];
        }
        const { q, try_no } = batch[n];
        return [{ iso_week: o.week, question_id: q.id, language: q.language, try_no, tries, model: r.model, ...readAnswer(r.value), agent_run_id: o.run_id, created_at: ports.clock.now().toISOString() }];
      });
      if (rows.length === 0) continue;
      await ports.db.insert(ANSWERS_TABLE, rows, { onConflict: ['iso_week', 'question_id', 'try_no'], ignoreDuplicates: true, returning: 'id' });
      counts.answers += rows.length;
      counts.named += rows.filter((r) => r.named).length;
    }
    const output = { ...counts, ...(stopped ? { stopped } : {}) };
    return counts.answers > 0 ? end('succeeded', output) : end('failed', output, lastCode ?? stopped ?? 'no_answer');
  } catch (e) {
    if (isConfigMissing(e)) throw e;
    // Not thrown: the run keeps what the model calls cost.
    return end('failed', counts, 'ask_failed');
  }
}
