// What visitors asked the website assistant (roadmap WP 3.3): the topic input for new articles (WP 7.1).
//
//   listQuestions(db)   GET /api/agent/chat-questions, staff only; also the function WP 7.1 reads
//
// Rules
//   - Source: chat_messages, role user, the newest READ_ROWS of the retention period (180 days, rpc chat_cleanup).
//     The outcome comes from the answer of the same turn: everything but 'answered' is a question the website does not
//     answer yet.
//   - Same words in the same language = one entry with a count. Newest first.
//   - No e-mail addresses and telephone numbers: they were replaced before the text was stored, and redact() runs again
//     here, so a rule that got better covers older rows as well. Names in free text can remain; the list is for staff.
//   - Nothing that ties a question to a person: no conversation id, no contact address.
//   - `suggested`: the text is one of the questions we wrote ourselves (article_questions). It says which suggestion is
//     clicked, not what is missing.

import type { ChatQuestion, ChatQuestions } from '../../../shared/src/agent-api';
import { articleAt } from '../content/chat-questions';
import type { Db, Row } from '../db/postgrest';
import { redact } from './redact';

export const READ_ROWS = 1000;
export const QUESTIONS_SHOWN = 100;
/** Values of one IN filter (D1 binds at most 100). */
const CHUNK = 50;

type Message = Row & { session_id: string; turn: number; content: string; language: string; page_path: string | null; created_at: string };

const sameWords = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[\s?!.]+/gu, ' ').trim();

async function inChunks<T>(values: readonly string[], read: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < values.length; i += CHUNK) out.push(...(await read(values.slice(i, i + CHUNK))));
  return out;
}

/** The suggested questions of the articles behind these paths, as language and words. */
async function suggestedOn(db: Db, paths: readonly string[]): Promise<Set<string>> {
  const slugs = [...new Set(paths.flatMap((p) => articleAt(p)?.slug ?? []))];
  const articles = await inChunks(slugs, (part) => db.select<Row & { id: string }>('articles', { columns: 'id', filters: [['slug', 'in', part]] }));
  const rows = await inChunks(articles.map((a) => a.id), (part) => db.select<Row & { language: string; questions: unknown }>('article_questions', { columns: 'language,questions', filters: [['article_id', 'in', part]] }));
  return new Set(rows.flatMap((r) => (Array.isArray(r.questions) ? r.questions : []).map((q) => `${r.language} ${sameWords(String(q))}`)));
}

export async function listQuestions(db: Db): Promise<ChatQuestions> {
  const rows = await db.select<Message>('chat_messages', {
    columns: 'session_id,turn,content,language,page_path,created_at',
    filters: [['role', 'eq', 'user']],
    order: [{ column: 'created_at', ascending: false }],
    limit: READ_ROWS,
  });
  const groups = new Map<string, { entry: ChatQuestion; newest: Message }>();
  for (const r of rows) {
    const text = redact(r.content).text;
    const key = `${r.language} ${sameWords(text)}`;
    const known = groups.get(key);
    if (known) known.entry.count++;
    else groups.set(key, { entry: { text, language: r.language, page: r.page_path, count: 1, last_at: r.created_at, outcome: null, suggested: false }, newest: r });
  }
  const shown = [...groups].slice(0, QUESTIONS_SHOWN);
  const answers = await inChunks([...new Set(shown.map(([, g]) => g.newest.session_id))], (part) =>
    db.select<Row & { session_id: string; turn: number; outcome: string | null }>('chat_messages', { columns: 'session_id,turn,outcome', filters: [['role', 'eq', 'assistant'], ['session_id', 'in', part]] }));
  const outcomes = new Map(answers.map((a) => [`${a.session_id} ${a.turn}`, a.outcome]));
  const suggested = await suggestedOn(db, shown.flatMap(([, g]) => g.entry.page ?? []));
  const questions = shown.map(([key, g]) => ({ ...g.entry, outcome: outcomes.get(`${g.newest.session_id} ${g.newest.turn}`) ?? null, suggested: suggested.has(key) }));
  return { v: 1, ok: true, questions, more: groups.size > shown.length || rows.length === READ_ROWS };
}
