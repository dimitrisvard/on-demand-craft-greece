// Where the topics of new articles come from (roadmap WP 7.1): what people really searched for and asked.
//
//   search    gsc_query_stats through latestQueries(): searches at positions 8 to 30 (WP 7.2)
//   chat      listQuestions(): questions the website had no answer to (missingTopic(), WP 3.3)
//   request   the sentences with a question mark in the text a customer wrote into a request (rfqs, last 90 days)
//   lead      the same in the title and text of public posts (leads, last 60 days)
//
// Rules
//   - Every text passes cleanInput() before it is kept, counted or shown. The texts of a request are read here and
//     nowhere kept; no file, no drawing and nothing that was read out of one is touched.
//   - Call summaries do not exist yet (WP 5.1); they are one more source here when they do.
//   - A source that cannot be read is left out and named in the counts.

import { customerNames } from '../../../shared/src/business/partner-cost';
import { missingTopic } from '../../../shared/src/business/chat-outcome';
import { formatLogLine } from '../../../shared/src/http/log';
import { errorCode } from '../content/flag';
import type { Db, Row } from '../db/postgrest';
import { LOG_PREFIX } from '../env';
import { listQuestions } from '../chat/questions';
import { latestQueries } from '../search-console/figures';
import { cleanInput, questionsIn, vocabularyOf } from './clean';
import { stem } from './duplicates';

export type InputSource = 'search' | 'chat' | 'request' | 'lead';
export interface TopicInput {
  source: InputSource;
  text: string;
  /** Searches: how often shown; else how often asked. */
  count: number;
  position?: number;
}

const MAX: Readonly<Record<InputSource, number>> = { search: 40, chat: 30, request: 25, lead: 15 };
const MIN_IMPRESSIONS = 10;
const DAY = 86_400_000;
const QUESTIONS_PER_TEXT = 3;
/** Newest articles per language whose words count as known. */
const VOCABULARY_ARTICLES = 12;

/** The words of our newest articles in these languages, and of every title. */
export async function ownVocabulary(db: Db, titles: readonly string[], languages: Iterable<string>): Promise<Set<string>> {
  const texts = [...titles];
  for (const language of new Set(['en', ...languages])) {
    const rows = await db.select<Row & { title: string; content: string | null }>('articles', { columns: 'title,content', filters: [['language', 'eq', language], ['status', 'eq', 'published']], order: [{ column: 'created_at', ascending: false }], limit: VOCABULARY_ARTICLES });
    for (const r of rows) texts.push(r.title, r.content ?? '');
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

  const vocabulary = await ownVocabulary(db, titles, [...searches.map((s) => s.language ?? 'en'), ...asked.map((a) => a.language)].filter((l) => /^[a-z]{2}$/.test(l)));
  const kept = new Map<string, TopicInput>();
  const counts: Record<string, number> = { search: 0, chat: 0, request: 0, lead: 0, dropped: 0 };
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
    const names = [...customerNames({ company: r.company_name, first_name: r.contact_first_name, last_name: r.contact_last_name }), ...[r.address, r.city, r.contact_first_name].map((x) => (x ?? '').trim()).filter((x) => x.length >= 3)];
    for (const s of questionsIn(`${r.description ?? ''}\n${r.general_notes ?? ''}`).slice(0, QUESTIONS_PER_TEXT)) add('request', s, 1, names);
  }
  for (const l of leads) for (const s of questionsIn(`${l.title ?? ''}\n${l.body ?? ''}`).slice(0, QUESTIONS_PER_TEXT)) add('lead', s, 1, (l.author ?? '').length >= 3 ? [l.author!] : []);
  return { inputs: [...kept.values()], counts, failed };
}
