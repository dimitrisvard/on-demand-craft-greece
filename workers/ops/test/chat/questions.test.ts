// Roadmap WP 3.3 on the real data engine: GET /api/chat (suggested questions) and what visitors asked, for staff.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { isChatQuestions, type ChatQuestions } from '../../../shared/src/agent-api';
import type { OpsCall, Principal } from '../../../shared/src/http/rpc';
import type { OpsHono } from '../../src/env';
import type { Ports } from '../../src/ports/index';
import { createAgentAdminHandlers } from '../../src/routes/agent-admin';
import { handleChat } from '../../src/routes/chat';
import { chatWorld, scriptedModel, type ChatWorld } from './helpers';

const EN = '0b9f0c1e-8a53-4c0a-9d57-3a0f4a1c2b3d';
const FI = '1b9f0c1e-8a53-4c0a-9d57-3a0f4a1c2b3d';
const GROUP = '2b9f0c1e-8a53-4c0a-9d57-3a0f4a1c2b3d';
const uid = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

let w: ChatWorld;
beforeEach(async () => {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  w = chatWorld(['A wall of 0.8 mm is common [1].', 'NO_ANSWER']);
  const db = w.deps.ports.db;
  const base = { content: '<p>x</p>', status: 'published', translation_id: GROUP };
  await db.insert('articles', [
    { ...base, id: EN, title: 'Walls', slug: 'walls', language: 'en' },
    { ...base, id: FI, title: 'Seinämät', slug: 'seinämät', language: 'fi' },
  ]);
  await db.insert('article_questions', [
    { article_id: EN, language: 'en', questions: ['How thin can aluminium walls be?', 'Why do thin walls bend?'] },
    { article_id: FI, language: 'fi', questions: ['Kuinka ohut seinämä voi olla?'] },
  ]);
  await w.addPage({ key: `a:${EN}`, lang: 'en', url: '/en/blog/walls', title: 'Walls', text: 'Thin aluminium walls bend. A wall of 0.8 mm is common.' });
});
afterEach(() => {
  w.close();
  vi.restoreAllMocks();
});

const get = async (page: string | null): Promise<Response> => {
  const call: OpsCall = { v: 1, requestId: 'r', endpoint: 'chat', action: 'get', functionUrl: '/api/chat', principal: { class: 'ANON' } };
  return handleChat(new Request(`https://www.micronshub.eu/api/chat${page === null ? '' : `?page=${encodeURIComponent(page)}`}`), w.env, call, () => {}, w.deps);
};

describe('GET /api/chat', () => {
  it('the stored questions of the article in its language; none for other pages', async () => {
    const r = await get('/en/blog/walls');
    expect([r.status, await r.json(), r.headers.get('cache-control')]).toEqual([200, { v: 1, questions: ['How thin can aluminium walls be?', 'Why do thin walls bend?'] }, 'public, max-age=300']);
    expect(await (await get('/fi/blogi/sein%C3%A4m%C3%A4t')).json()).toEqual({ v: 1, questions: ['Kuinka ohut seinämä voi olla?'] });
    for (const page of ['/de/blog/walls', '/en/blog/none', '/en/services/cnc-machining', '/en/blog', '/%E0%A4%A']) expect(await (await get(page)).json(), page).toEqual({ v: 1, questions: [] });
    for (const page of [null, 'x', '//evil.example']) expect((await get(page)).status, String(page)).toBe(400);
  });

  it('switched off: an unknown path; on for service pages only: no questions', async () => {
    w.flag({ enabled: true, value: { pages: 'services' } });
    expect(await (await get('/en/blog/walls')).json()).toEqual({ v: 1, questions: [] });
    w.flag({ enabled: false });
    expect((await get('/en/blog/walls')).status).toBe(404);
  });
});

describe('the asked questions for staff', () => {
  const call = async (principal: Principal): Promise<Response> => {
    const a = new Hono<OpsHono>();
    a.use('*', async (c, next) => {
      c.set('call', { v: 1, requestId: 'r', endpoint: 'agent', action: 'chat-questions', functionUrl: '/api/agent/chat-questions', principal });
      await next();
    });
    a.all('*', createAgentAdminHandlers(() => w.ports as unknown as Ports).handleChatQuestions);
    return a.request('/api/agent/chat-questions', {}, w.env);
  };

  it('counts the same words once, says how the answer came about, and holds no address, number or conversation', async () => {
    const page = '/en/blog/walls';
    await w.ask({ message: 'How thin can aluminium walls be?', lang: 'en', page }, { ip: 'a' });
    await w.ask({ message: 'how thin can  aluminium walls be', lang: 'en', page }, { ip: 'b' });
    await w.ask({ message: 'Do walls rust? Write to jane@example.test or +49 170 1234567', lang: 'en', page }, { ip: 'c' });
    // A row from a time when the number was not recognised.
    await w.deps.ports.db.update('chat_messages', { content: 'Do walls rust? Write to old@example.test' }, { filters: [['content', 'ilike', 'Do walls rust? Write to [e-mail] or [phone]']] });
    w.flag({ enabled: false });
    const res = await call({ class: 'STAFF', uid });
    const body = (await res.json()) as ChatQuestions;
    expect(isChatQuestions(body)).toBe(true);
    expect(body.questions.map((q) => [q.text.startsWith('Do walls'), q.count, q.suggested, q.page]).sort()).toEqual([[false, 2, true, page], [true, 1, false, page]]);
    expect(body.questions.every((q) => q.outcome !== null)).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/example\.test|1234567|session/);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('an outage does not turn an answered question into a missing topic', async () => {
    const outcomes = async () => ((await (await call({ class: 'STAFF', uid })).json()) as ChatQuestions).questions.map((q) => [q.text, q.count, q.outcome]);
    const ask = (message: string, ip: string) => w.ask({ message, lang: 'en', page: '/en/blog/walls' }, { ip });
    await ask('How thin can walls be?', 'a');
    w.deps.model = scriptedModel([new Error('down')]);
    await ask('How thin can walls be', 'b');
    await ask('Why do walls bend?', 'c');
    expect((await outcomes()).sort()).toEqual([['How thin can walls be', 2, 'answered'], ['Why do walls bend?', 1, 'failed']]);
    // As if no answer had been stored for these questions.
    await w.deps.ports.db.update('chat_messages', { turn: 19 }, { filters: [['outcome', 'eq', 'failed']] });
    expect((await outcomes()).sort()).toEqual([['How thin can walls be', 2, 'answered'], ['Why do walls bend?', 1, null]]);
  });

  it('answers 403 to everybody else', async () => {
    for (const p of [{ class: 'ANON' }, { class: 'USER', uid }, { class: 'STAFF' }]) expect((await call(p as Principal)).status).toBe(403);
  });
});
