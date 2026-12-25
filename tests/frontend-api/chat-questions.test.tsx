// "Asked on the website" on the Auto-Blog page (src/components/leads/ChatQuestionList.tsx, roadmap WP 3.3).
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ChatQuestionList from '@/components/leads/ChatQuestionList';
import { flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const q = (text: string, outcome: string | null) => ({ text, language: 'en', page: '/en/blog/walls', count: 2, last_at: '2026-12-24T10:00:00+00:00', outcome, suggested: false });
let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});

async function open(questions: () => Response): Promise<HTMLElement> {
  stubFetch((call) => (call.url.endsWith('/status') ? jsonResponse(200, { v: 1, ok: true, actions: ['decision', 'start', 'file'], principal: 'STAFF' }) : questions()));
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mounted = await render(createElement(QueryClientProvider, { client }, createElement(ChatQuestionList)));
  for (let i = 0; i < 5; i++) await flush(20);
  return mounted.container;
}

describe('ChatQuestionList', () => {
  it('lists the questions, those without an answer first, as text', async () => {
    const c = await open(() => jsonResponse(200, { v: 1, ok: true, questions: [q('How thin?', 'answered'), q('<b>Rust</b>?', 'no_answer')], more: false }));
    expect([...c.querySelectorAll('li p:first-child')].map((p) => p.textContent)).toEqual(['<b>Rust</b>?', 'How thin?']);
    expect(c.querySelector('b')).toBeNull();
    expect(c.textContent).toContain('asked 2 times');
  });

  it('a technical failure is no missing topic', async () => {
    const c = await open(() => jsonResponse(200, { v: 1, ok: true, questions: [q('A?', 'failed'), q('B?', null), q('C?', 'refused'), q('D?', 'filtered')], more: false }));
    expect([...c.querySelectorAll('li')].map((li) => li.querySelectorAll('p')[1].querySelector('span')!.textContent)).toEqual([
      'No answer on the website', 'Could not be answered (technical error)', 'Could not be answered (technical error)', 'Declined by the assistant',
    ]);
  });

  it('links a page of this site only', async () => {
    const pages = ['/en/blog/walls', '/\\evil.example/login', '//evil.example', 'https://evil.example'];
    const c = await open(() => jsonResponse(200, { v: 1, ok: true, questions: pages.map((page) => ({ ...q('A?', 'answered'), page })), more: false }));
    expect([...c.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/en/blog/walls']);
  });

  it('shows nothing without a question, and says so when the list cannot be read', async () => {
    expect((await open(() => jsonResponse(200, { v: 1, ok: true, questions: [], more: false }))).textContent).toBe('');
    await mounted!.unmount();
    expect((await open(() => jsonResponse(500, { error: 'server_error' }))).querySelector('[role=alert]')).not.toBeNull();
  });
});
