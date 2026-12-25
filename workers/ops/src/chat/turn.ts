// One turn of the website assistant (roadmap WP 3.2): claims the turn, streams the checked answer, records text and
// cost. The route is src/routes/chat.ts, the knowledge part answer.ts.
//
//   beginTurn(db, ...)     every limit and cap in one transaction (rpc chat_turn_begin); refuses with a reason
//   runTurn(d, t, send)    answers; `send` gets the events in order. It never throws.
//
// Rules
//   - The turn is paid before it runs: the run row holds RESERVE_CENTS until the real cost is known. A cost that is not
//     known (a failed call) keeps the reservation.
//   - A visitor who closes the page does not stop the turn: its cost and texts are still written.
//   - Conversation text goes to chat_messages only: never to a log line, a run row, an event or an error.

import { CHAT_REFUSALS, type ChatRefusal } from '../../../shared/src/data/rpc/chat';
import { formatLogLine } from '../../../shared/src/http/log';
import type { Lang } from '../../../../middleware/types';
import { closeRun } from '../agents/runs';
import { patchRun } from '../db/repos/agent-runs';
import type { Db, Row } from '../db/postgrest';
import { LOG_PREFIX } from '../env';
import { answerQuestion, type AnswerDeps, type AnswerResult } from './answer';
import type { HistoryMessage } from './prompt';
import {
  CHAT_PROMPT, IP_MAX_MESSAGES, IP_MAX_SESSIONS, RESERVE_CENTS, SESSION_MAX_MESSAGES, SESSION_MINUTES, type ChatSettings,
} from './settings';
import { FIXED_TEXTS, quotePath } from './texts';

export interface TurnStart {
  tokenSha256: string;
  fresh: boolean;
  lang: Lang;
  page: string | null;
  ipKey: string;
}

export interface Turn {
  run_id: string;
  session_id: string;
  /** 1 = first message of the conversation. */
  turn: number;
}

export async function beginTurn(db: Db, t: TurnStart, settings: ChatSettings, tenant: string): Promise<{ turn: Turn } | { refused: ChatRefusal }> {
  const r = await db.rpc<{ ok?: unknown; reason?: unknown } & Partial<Turn>>('chat_turn_begin', {
    p_token_sha256: t.tokenSha256,
    p_new: t.fresh,
    p_language: t.lang,
    p_page: t.page,
    p_ip_key: t.ipKey,
    p_limits: {
      session_messages: SESSION_MAX_MESSAGES,
      ip_messages: IP_MAX_MESSAGES,
      ip_sessions: IP_MAX_SESSIONS,
      day_cents: settings.day_cents,
      month_cents: settings.month_cents,
      session_minutes: SESSION_MINUTES,
    },
    p_reserve_cents: RESERVE_CENTS,
    p_tenant_id: tenant,
  });
  if (r?.ok === true && r.run_id && r.session_id && Number.isInteger(r.turn)) return { turn: { run_id: r.run_id, session_id: r.session_id, turn: r.turn as number } };
  const reason = CHAT_REFUSALS.find((x) => x === r?.reason);
  if (r?.ok === false && reason) return { refused: reason };
  throw new Error('chat_turn_begin: unexpected answer');
}

/** The conversation as the model reads it: without the fixed sentences, which are not its own words. */
async function readHistory(db: Db, sessionId: string): Promise<HistoryMessage[]> {
  const rows = await db.select<Row & { role: string; content: string; language: string }>('chat_messages', {
    columns: 'role,content,language,turn',
    filters: [['session_id', 'eq', sessionId]],
    order: [{ column: 'turn', ascending: false }, { column: 'role', ascending: true }], // newest first; assistant < user
    limit: 12,
  });
  return rows.reverse().flatMap((r) => {
    let text = r.content;
    if (r.role === 'assistant') for (const fixed of Object.values(FIXED_TEXTS[r.language as Lang] ?? {})) text = text.replace(fixed, '');
    text = text.replace(/\s+/g, ' ').trim();
    return text === '' ? [] : [{ role: r.role === 'user' ? ('user' as const) : ('assistant' as const), content: text }];
  });
}

export type ChatEvent =
  | { event: 'start'; data: { session: string; turns_left: number } }
  | { event: 'text'; data: { text: string } }
  | { event: 'sources'; data: { sources: Array<{ n: number; title: string; url: string }> } }
  | { event: 'closing'; data: { text: string; url: string } }
  | { event: 'contact'; data: Record<string, never> }
  | { event: 'done'; data: { outcome: string } };

export interface TurnInput {
  turn: Turn;
  /** Plain session token, for the browser. */
  token: string;
  /** Without e-mail addresses and telephone numbers. */
  question: string;
  /** The visitor typed an e-mail address. */
  email: boolean;
  lang: Lang;
  page: string | null;
  minScore: number;
  tenant: string;
}

export async function runTurn(d: AnswerDeps, t: TurnInput, send: (e: ChatEvent) => void): Promise<void> {
  const { run_id, session_id, turn } = t.turn;
  let result: AnswerResult | null = null;
  try {
    send({ event: 'start', data: { session: t.token, turns_left: Math.max(0, SESSION_MAX_MESSAGES - turn) } });
    const history = turn > 1 ? await readHistory(d.db, session_id) : [];
    const answer = answerQuestion(d, {
      question: t.question, lang: t.lang, page: t.page ?? undefined, history, first: turn === 1, minScore: t.minScore,
      meta: { agent: 'chat', run_id, tenant_id: t.tenant },
    });
    let closing = '';
    let next = await answer.next();
    while (!next.done) {
      if (next.value.fixed === 'closing') closing = next.value.text;
      else send({ event: 'text', data: { text: next.value.text } });
      next = await answer.next();
    }
    result = next.value;
    send({ event: 'sources', data: { sources: result.sources } });
    send({ event: 'closing', data: { text: closing, url: quotePath(t.lang) } });
    if (t.email) send({ event: 'contact', data: {} });
    send({ event: 'done', data: { outcome: result.outcome } });
  } catch {
    send({ event: 'done', data: { outcome: 'failed' } });
  }
  await finish(d.db, t, result);
}

/** Texts, then the conversation is free again, then the run. Each step alone: one that fails does not stop the next. */
async function finish(db: Db, t: TurnInput, r: AnswerResult | null): Promise<void> {
  const { run_id, session_id, turn } = t.turn;
  const step = async (what: string, work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'chat turn not recorded', { what, run_id }));
    }
  };
  await step('messages', () => {
    const base = { session_id, turn, language: t.lang, page_path: t.page };
    return db.insert('chat_messages', [
      { ...base, role: 'user', content: t.question, sources: [], outcome: null },
      ...(r ? [{ ...base, role: 'assistant', content: r.text, sources: r.sources.map((s) => ({ title: s.title, url: s.url })), outcome: r.outcome }] : []),
    ]);
  });
  await step('session', () => db.update('chat_sessions', { busy_until: null }, { filters: [['id', 'eq', session_id]] }));
  await step('run', async () => {
    const failed = !r || r.outcome === 'failed';
    const output = r ? { outcome: r.outcome, turn, dropped: r.dropped, prompt: CHAT_PROMPT } : { turn };
    if (r?.costKnown) await closeRun(db, run_id, { status: failed ? 'failed' : 'succeeded', ...(failed ? { error: 'answer_failed' } : {}), output }, r.usage);
    // The cost column keeps the reservation.
    else await patchRun(db, run_id, { status: 'failed', error: 'answer_failed', finished_at: new Date().toISOString(), output });
  });
}

