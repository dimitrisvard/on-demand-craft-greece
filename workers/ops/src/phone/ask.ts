// A question of a caller (roadmap WP 5.1): the turn, the caps and the answer of the website assistant (src/chat/), with
// the prompt for spoken answers. No rule of an answer is in here: src/chat/output-filter.ts has them for both.
//
//   askQuestion(d, q, say)    `say` gets the checked sentences in their order; -> { text, failed }. It never throws.
//
// Rules
//   - Every question is claimed and paid for by rpc chat_turn_begin (agent 'phone', a cap of its own) before the model
//     is called, and settled afterwards.
//   - A cap that is reached, a limit or an error: the fixed sentence "I cannot answer questions at the moment", never a
//     guess. failed = the caller did not get what the assistant is there for; the call is then announced as missed.
//   - chat_sessions holds the counters only. The text of a call is in its notes (src/do/phone-call.ts).

import { formatLogLine } from '../../../shared/src/http/log';
import { DEFAULT_TENANT_ID } from '../agents/flags';
import { answerQuestion, type AnswerResult } from '../chat/answer';
import { capNotice, isCapRefusal } from '../chat/caps';
import type { ChatModel } from '../chat/model';
import type { HistoryMessage } from '../chat/prompt';
import { PHONE_PROMPT } from '../chat/settings';
import { fixedText, type FixedText } from '../chat/texts';
import { beginTurn, settleTurn } from '../chat/turn';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { SiteVectors } from '../site-index/vectors';
import { VOICE_FLAG, type PhoneLang, type VoiceSettings } from './number';
import { ANSWER_TEXTS } from './texts';

export interface AskDeps {
  env: OpsEnv;
  ports: Pick<Ports, 'db' | 'embed' | 'clock' | 'telegram'>;
  vectors: SiteVectors;
  model: ChatModel;
}

export interface PhoneQuestion {
  call_id: string;
  /** Key of the caller's number; null for a hidden one, which then has the limits of this call only. */
  number_key: string | null;
  lang: PhoneLang;
  question: string;
  history: HistoryMessage[];
  /** First question of the call. */
  first: boolean;
  settings: VoiceSettings;
}

const spoken = (lang: PhoneLang, key: FixedText): string => ANSWER_TEXTS[lang][key] ?? fixedText(lang, key);

async function sha256(text: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function askQuestion(d: AskDeps, q: PhoneQuestion, say: (text: string) => void): Promise<{ text: string; failed: boolean }> {
  const said: string[] = [];
  const speak = (text: string): void => {
    said.push(text);
    say(text);
  };
  const unavailable = (failed: boolean): { text: string; failed: boolean } => {
    speak(spoken(q.lang, 'unavailable'));
    return { text: said.join(' '), failed };
  };
  const tenant = d.env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  try {
    const tokenSha256 = await sha256(`phone:${q.call_id}`);
    const begin = (fresh: boolean) => beginTurn(d.ports.db, {
      tokenSha256, fresh, lang: q.lang, page: null, ipKey: `phone:${q.number_key ?? q.call_id}`, channel: 'phone',
    }, q.settings, tenant);
    let begun = await begin(q.first);
    // The first question failed before its session was written, or after that: the other case is tried once.
    if ('refused' in begun && begun.refused === 'session_expired') begun = await begin(!q.first);
    if ('refused' in begun) {
      if (isCapRefusal(begun.refused)) await capNotice(d.env, d.ports, VOICE_FLAG, begun.refused, q.settings);
      return unavailable(true);
    }
    let result: AnswerResult | null = null;
    try {
      const answer = answerQuestion({ db: d.ports.db, embed: d.ports.embed, vectors: d.vectors, model: d.model }, {
        question: q.question, lang: q.lang, history: q.history, first: false, minScore: q.settings.min_score, style: 'phone', meta: { agent: 'phone', run_id: begun.turn.run_id, tenant_id: tenant },
      });
      let next = await answer.next();
      while (!next.done) {
        speak(next.value.fixed ? spoken(q.lang, next.value.fixed) : next.value.text);
        next = await answer.next();
      }
      result = next.value;
    } finally {
      await settleTurn(d.ports.db, begun.turn, result, PHONE_PROMPT);
    }
    return { text: said.join(' '), failed: result.outcome === 'failed' };
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'phone question failed', { call_id: q.call_id }));
    return unavailable(true);
  }
}
