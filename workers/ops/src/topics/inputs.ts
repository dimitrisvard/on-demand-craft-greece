// Where the topics of new articles come from (roadmap WP 7.1): what people really searched for and asked.
//
//   search    gsc_query_stats through latestQueries(): searches at positions 8 to 30 (WP 7.2)
//   chat      listQuestions(): questions the website had no answer to (missingTopic(), WP 3.3)
//   request   the sentences with a question mark in the text a customer wrote into a request (rfqs, last 90 days)
//   lead      the same in the title and text of public posts (leads, last 60 days)
//   call      what callers asked the phone assistant (phone_calls.summary, last 90 days, WP 5.1)
//
// Rules
//   - Every text passes cleanInput() before it is kept, counted or shown. The texts of a request are read here and
//     nowhere kept; no file, no drawing and nothing that was read out of one is touched.
//   - Of a call only the questions are read, not the recording, the notes or the details of a quote request. The caller's
//     name, company and address are read to drop a question that holds them. A question in which somebody says who is
//     speaking, or that is dictated in number words, is dropped as well.
//   - A source that cannot be read is left out and named in the counts.

import { customerNames } from '../../../shared/src/business/partner-cost';
import { isAssistantNote } from '../../../shared/src/business/assistant-quote';
import { missingTopic } from '../../../shared/src/business/chat-outcome';
import { plainLead } from '../../../shared/src/business/post-text';
import { formatLogLine } from '../../../shared/src/http/log';
import { studyGroups } from '../case-studies/articles';
import { errorCode } from '../content/flag';
import type { Db, Row } from '../db/postgrest';
import { LOG_PREFIX } from '../env';
import { numberWordsOf } from '../chat/number-words';
import { listQuestions } from '../chat/questions';
import { askedQuestions } from '../phone/conversation';
import { latestQueries } from '../search-console/figures';
import { cleanInput, questionsIn, vocabularyOf } from './clean';
import { stem } from './duplicates';

export type InputSource = 'search' | 'chat' | 'request' | 'lead' | 'call';
export interface TopicInput {
  source: InputSource;
  text: string;
  /** Searches: how often shown; else how often asked. */
  count: number;
  position?: number;
}

const MAX: Readonly<Record<InputSource, number>> = { search: 40, chat: 30, request: 25, lead: 15, call: 20 };
const MIN_IMPRESSIONS = 10;
const DAY = 86_400_000;
const QUESTIONS_PER_TEXT = 3;
/** How somebody on the telephone says who is speaking, beside what clean.ts knows. */
const SPEAKING = /(?<!\p{L})(?:this is|(?:i['’]m|i am) \p{L}+ (?:from|of|at)|speaking|calling (?:from|for)|on behalf of|hier (?:ist|spricht)|am apparat|im auftrag|qui (?:è|parla)|sono (?:il|la|di)|chiamo (?:da|per)|parlo per|είμαι (?:ο|η|από)|εδώ (?:ο|η)|μιλάει|μιλάτε με|τηλεφωνώ από|εκ μέρους)(?!\p{L})/iu;
/** So many number words in one question are a dictated number. */
const DICTATED = 3;
const wordsOf = (text: string): string[] => text.split(/[^\p{L}\d]+/u).filter(Boolean);

function mayBeTopic(question: string): boolean {
  return !SPEAKING.test(question) && wordsOf(question).filter((w) => numberWordsOf(w).size > 0).length < DICTATED;
}

/** Newest articles per language whose words count as known. */
const VOCABULARY_ARTICLES = 12;

/** The words of our newest articles in these languages, and of every title. Not those of case studies: a customer's
 *  name is no known word. */
export async function ownVocabulary(db: Db, titles: readonly string[], languages: Iterable<string>): Promise<Set<string>> {
  const texts = [...titles];
  const studies = await studyGroups(db);
  for (const language of new Set(['en', ...languages])) {
    const rows = await db.select<Row & { translation_id: string | null; title: string; content: string | null }>('articles', { columns: 'translation_id,title,content', filters: [['language', 'eq', language], ['status', 'eq', 'published']], order: [{ column: 'created_at', ascending: false }], limit: VOCABULARY_ARTICLES * 2 });
    for (const r of rows.filter((a) => !studies.has(a.translation_id ?? '')).slice(0, VOCABULARY_ARTICLES)) texts.push(r.title, r.content ?? '');
  }
  return vocabularyOf(texts);
}

export async function topicInputs(db: Db, now: Date, titles: readonly string[]): Promise<{ inputs: TopicInput[]; counts: Record<string, number>; failed: InputSource[] }> {
  const failed: InputSource[] = [];
  const read = async <T>(source: InputSource, fn: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await fn();
    } catch (e) {
      console.error(formatLogLine(LOG_PREFIX, 'topic source not read', { source, code: errorCode(e) }));
      failed.push(source);
      return [];
    }
  };
  const since = (days: number): string => new Date(now.getTime() - days * DAY).toISOString();
  const searches = await read('search', () => latestQueries(db, { position: [8, 30], min_impressions: MIN_IMPRESSIONS, limit: 300 }));
  const asked = await read('chat', async () => (await listQuestions(db)).questions.filter((q) => missingTopic(q.outcome) && !q.suggested));
  const requests = await read('request', () => db.select<Row & { description: string | null; general_notes: string | null; company_name: string | null; contact_first_name: string | null; contact_last_name: string | null; address: string | null; city: string | null }>('rfqs', {
    columns: 'description,general_notes,company_name,contact_first_name,contact_last_name,address,city', filters: [['created_at', 'gte', since(90)]], order: [{ column: 'created_at', ascending: false }], limit: 300,
  }));
  const leads = await read('lead', () => db.select<Row & { title: string | null; body: string | null; author: string | null }>('leads', { columns: 'title,body,author', filters: [['discovered_at', 'gte', since(60)]], order: [{ column: 'discovered_at', ascending: false }], limit: 200 }));

  const calls = await read('call', () => db.select<Row & { summary: string | null; language: string; name: string | null; company: string | null; email: string | null }>('phone_calls', { columns: 'summary,language,name,company,email', filters: [['created_at', 'gte', since(90)]], order: [{ column: 'created_at', ascending: false }], limit: 300 }));

  const vocabulary = await ownVocabulary(db, titles, [...searches.map((s) => s.language ?? 'en'), ...asked.map((a) => a.language), ...calls.map((c) => c.language)].filter((l) => /^[a-z]{2}$/.test(l)));
  const kept = new Map<string, TopicInput>();
  const counts: Record<string, number> = { search: 0, chat: 0, request: 0, lead: 0, call: 0, dropped: 0 };
  const add = (source: InputSource, raw: string, count: number, names: readonly string[] = [], position?: number): void => {
    const text = cleanInput(raw, { vocabulary, names });
    if (text === null) {
      counts.dropped++;
      return;
    }
    const key = [...new Set(text.toLowerCase().split(/[^\p{L}\d.]+/u).filter(Boolean).map(stem))].sort().join(' ');
    const same = kept.get(key);
    if (same) same.count += count;
    else if (counts[source] < MAX[source]) {
      kept.set(key, { source, text, count, ...(position === undefined ? {} : { position }) });
      counts[source]++;
    }
  };
  for (const s of searches) add('search', s.query, s.impressions, [], s.position);
  for (const q of asked) add('chat', q.text, q.count);
  for (const r of requests) {
    // Words of an AI assistant are no question of a customer (roadmap WP 9.2).
    if (isAssistantNote(r.description)) continue;
    const names = [...customerNames({ company: r.company_name, first_name: r.contact_first_name, last_name: r.contact_last_name }), ...[r.address, r.city, r.contact_first_name].map((x) => (x ?? '').trim()).filter((x) => x.length >= 3)];
    for (const s of questionsIn(`${r.description ?? ''}\n${r.general_notes ?? ''}`).slice(0, QUESTIONS_PER_TEXT)) add('request', s, 1, names);
  }
  for (const l of leads.map(plainLead)) for (const s of questionsIn(`${l.title ?? ''}\n${l.body ?? ''}`).slice(0, QUESTIONS_PER_TEXT)) add('lead', s, 1, (l.author ?? '').length >= 3 ? [l.author!] : []);
  for (const c of calls) {
    const names = [...customerNames({ company: c.company }), ...[c.name, ...wordsOf(c.name ?? ''), ...wordsOf((c.email ?? '').split('@')[0])].map((x) => (x ?? '').trim()).filter((x) => x.length >= 3)];
    for (const q of askedQuestions(c.summary ?? '').slice(0, QUESTIONS_PER_TEXT)) {
      if (mayBeTopic(q)) add('call', q, 1, names);
      else counts.dropped++;
    }
  }
  return { inputs: [...kept.values()], counts, failed };
}
