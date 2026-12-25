// The streamed model call of the website assistant (roadmap WP 3.2), through the AI Gateway (route 'chat').
//
// Rules
//   - No tool, no structured output, one user turn. The model can do nothing but write text.
//   - A stream ends with its stop reason and usage. A call that fails throws; what it has cost is then unknown, and the
//     caller keeps the reserved cost of the turn.
//   - Nothing of the request or the answer is logged (the gateway stores no payload either: gatewayHeaders()).

import { anthropicFor, LLM_ROUTES, type AnthropicForOptions } from '../agents/gateway';
import type { OpsEnv } from '../env';
import type { LlmMeta, LlmUsage } from '../ports/index';
import { usageOf } from '../ports/llm';

/** Longest time one answer may take. */
export const ANSWER_TIMEOUT_MS = 45_000;

export interface ModelCall {
  prompt: string;
  system: string;
  user: string;
  maxTokens: number;
  effort: 'low' | 'medium' | 'high';
  meta: LlmMeta;
}

export interface ModelEnd {
  stop: string;
  usage: LlmUsage;
}

/** Yields the text as it arrives; returns how the answer ended. */
export type ChatModel = (call: ModelCall) => AsyncGenerator<string, ModelEnd>;

export function gatewayChatModel(env: OpsEnv, o: AnthropicForOptions = {}): ChatModel {
  return async function* (c) {
    const client = await anthropicFor(env, { ...c.meta, prompt: c.prompt }, o);
    const { model } = LLM_ROUTES.chat;
    const stream = client.messages.stream(
      { model, max_tokens: c.maxTokens, output_config: { effort: c.effort }, system: c.system, messages: [{ role: 'user', content: c.user }] },
      { signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) },
    );
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
    }
    const message = await stream.finalMessage();
    return { stop: message.stop_reason ?? 'unknown', usage: usageOf(message.usage, message.model, model) };
  };
}
