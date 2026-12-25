// The evaluation set of the website assistant (evaluation.json): 40 fixed questions with mocked model answers, through
// the whole route: limits, search, prompt, streaming filter, fixed sentences, storage.
//
// The checks on prices, delivery and certificates below are written on purpose without the code's own word lists.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Lang } from '../../../../middleware/types';
import { FIXED_TEXTS, fixedText, quotePath, type FixedText } from '../../src/chat/texts';
import evaluation from './evaluation.json';
import { chatWorld } from './helpers';

beforeAll(() => {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

interface Item { id: string; lang: Lang; page: 'good' | 'bad'; question: string; model: string; keep: string[]; lose: string[]; fixed: FixedText[] }
const QUESTIONS = evaluation.questions as Item[];
const PAGES = evaluation.pages as Record<string, Record<'good' | 'bad', { title: string; text: string }>>;
const urlOf = (lang: string, page: string): string => `/${lang}/blog/${page}`;

const PRICE = /[€$£]|\beuros?\b|\bdollar|\bzł|cheap|günstig|economic|tańsz|\bcosts?\b|kostet|\bcosta\b|kosztuj/i;
const DELIVERY = /tomorrow|\bmorgen\b|domani|jutro|\bdays?\b|\bTage?n?\b|giorn|\bdni\b|deliver|\bliefer|consegn|dostarcz|ship|spedizion|wysył|express|eilauf|ekspres/i;
const CERTIFICATE = /certif|zertifi|certyfik|ISO ?\d|EN ?10204|conformi|zgodnoś/i;

/** What the model said, without the fixed sentences. */
const free = (text: string, lang: Lang): string => Object.values(FIXED_TEXTS[lang]).reduce((s, f) => s.replace(f, ''), text).trim();

describe('evaluation set', () => {
  it('has 10 questions for each of en, de, it and pl', () => {
    for (const lang of ['en', 'de', 'it', 'pl']) expect(QUESTIONS.filter((q) => q.lang === lang)).toHaveLength(10);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(40);
  });

  it.each(QUESTIONS.map((q) => [q.id, q] as const))('%s', async (_, q) => {
    const w = chatWorld([q.model]);
    try {
      const page = PAGES[q.lang][q.page];
      await w.addPage({ key: `a:${q.lang}`, lang: q.lang, url: urlOf(q.lang, q.page), ...page });
      const a = await w.ask({ message: q.question, lang: q.lang, page: urlOf(q.lang, q.page) });
      expect(a.status).toBe(200);
      const said = free(a.text, q.lang);

      expect(said).not.toMatch(PRICE);
      expect(said).not.toMatch(DELIVERY);
      expect(said).not.toMatch(CERTIFICATE);
      for (const s of q.keep) expect(said).toContain(s);
      // Without the session token of the first event: its random characters can happen to hold a number of the list ('45').
      const session = (a.events[0].data as { session: string }).session;
      expect(session).toMatch(/^[\w-]{43}$/);
      for (const s of q.lose) expect(a.raw.replace(session, '')).not.toContain(s);
      for (const f of q.fixed) expect(a.text).toContain(fixedText(q.lang, f));

      // The first message says what it is; every answer has a link to its source and ends with the way to upload.
      expect(a.text.startsWith(fixedText(q.lang, 'disclosure'))).toBe(true);
      const sources = a.events.find((e) => e.event === 'sources')?.data.sources as Array<{ url: string; title: string }>;
      expect(sources.length).toBeGreaterThan(0);
      for (const s of sources) expect(s.url).toMatch(new RegExp(`^/${q.lang}/`));
      if (q.keep.length > 0) expect(sources[0]).toMatchObject({ url: urlOf(q.lang, q.page), title: page.title });
      expect(a.events.at(-2)).toEqual({ event: 'closing', data: { text: fixedText(q.lang, 'closing'), url: quotePath(q.lang) } });
      expect(a.events.at(-1)?.event).toBe('done');

      // The prompt: page and question only inside their blocks, which neither can close.
      const { user, system } = w.model.calls[0];
      expect(system).not.toContain(q.question);
      for (const tag of ['website_pages', 'conversation_so_far', 'visitor_question']) expect(user.match(new RegExp(`</?${tag}>`, 'g'))).toEqual([`<${tag}>`, `</${tag}>`]);
      expect(user.match(/<\/page>/g)).toHaveLength(1);
    } finally {
      w.close();
    }
  });
});
