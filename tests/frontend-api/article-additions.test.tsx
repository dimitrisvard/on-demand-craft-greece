// What an article page adds below the text (src/pages/BlogPost.tsx): the line with the calculator of the topic (roadmap WP 10.4)
// and the box of the website assistant (WP 3.3). Order, nothing while both are off, nothing that arrives after the article.
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ARTICLE_TOOLS } from '../../middleware/tools/articles';
import { toolPath } from '../../middleware/tools/slugs';
import { act, flush, jsonResponse, render, stubFetch, type Mounted, type RecordedCall } from './helpers';

const [ARTICLE, TOOL] = Object.entries(ARTICLE_TOOLS)[0];
const row = vi.hoisted(() => ({ id: 'a1', title: 'Bending', slug: 'bending', content: '<p>Text</p>', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', translation_id: '' }));
vi.mock('@/integrations/supabase/client', () => {
  const query: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'not', 'limit']) query[name] = () => query;
  query.maybeSingle = async () => ({ data: row, error: null });
  return { supabase: { from: () => query } };
});
vi.mock('@/hooks/useBlogData', () => ({ blogLang: (l: string) => l, useBlogData: () => ({ data: undefined }) }));
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ isTenantSubdomain: false, isCustomDomain: false }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_: string, d: string) => d, i18n: { language: 'en' } }), initReactI18next: { type: '3rdParty', init() {} } }));

import BlogPost from '@/pages/BlogPost';

let mounted: Mounted | null = null;
let calls: RecordedCall[];
/** LINES_WAIT_MS of BlogPost.tsx: the article waits at most this long for the texts of its lines. Here the limit never
 *  runs out: reading the text files for the first time can take longer on a busy machine, and then the article is right to
 *  come without its line. `limits` counts how often the page waited. */
const LINES_WAIT_MS = 2000;
let limits = 0;
// The first test reads those files.
vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => {
  limits = 0;
  const real = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (fn: () => void, ms?: number, ...rest: unknown[]) => {
    if (ms !== LINES_WAIT_MS) return real(fn, ms, ...(rest as []));
    limits++;
    return 0;
  });
  row.translation_id = ARTICLE;
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-test');
  // The observer never fires: the reader is far above the box.
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  calls = stubFetch(() => jsonResponse(200, {})).calls;
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.head.innerHTML = '';
});

/** The page, and the HTML of the first moment that has the article. */
async function open(head: string): Promise<{ page: HTMLElement; first: string }> {
  document.head.innerHTML = head;
  let first = '';
  const seen = new MutationObserver(() => { if (!first && document.querySelector('.article-cta')) first = document.querySelector('.article-cta')!.outerHTML; });
  seen.observe(document.body, { childList: true, subtree: true });
  mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: ['/en/blog/bending'], future: { v7_startTransition: true, v7_relativeSplatPath: true } },
    createElement(Routes, null, createElement(Route, { path: '/:lang/blog/:slug', element: createElement(BlogPost) })))));
  const page = mounted.container;
  while (mounted && !page.querySelector('.article-cta')) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  while (mounted && row.translation_id === ARTICLE && !page.querySelector('.article-cta')!.textContent!.includes('Related services')) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  await act(async () => { await flush(10); });
  seen.disconnect();
  return { page, first };
}
const TOOLS = `<meta name="mh-tools" content="${TOOL}">`;
const CHAT = '<meta name="mh-chat" content="all">';

describe('below an article', () => {
  it('both on: the text, the calculator line, then the box with its reserved height; the line is there with the article', async () => {
    const { page, first } = await open(TOOLS + CHAT);
    const link = page.querySelector(`.article-cta a[href="${toolPath('en', TOOL)}"]`)!;
    const box = page.querySelector('.article-chat')!;
    expect(limits).toBe(1);
    expect(first).toContain(toolPath('en', TOOL));
    expect(page.querySelector('.prose')!.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(box.className).toContain('min-h-[376px]');
    expect(page.querySelector('.article-cta')!.outerHTML).toBe(first);
  });

  it('each one alone; both off: neither, and no request', async () => {
    const off = (await open('')).page.innerHTML;
    expect(off).not.toContain('/tools/');
    expect(off).not.toContain('article-chat');
    expect(calls).toEqual([]);
    mounted!.unmount();
    const line = (await open(TOOLS)).page;
    expect(line.querySelector('.article-chat')).toBeNull();
    line.querySelector(`a[href="${toolPath('en', TOOL)}"]`)!.parentElement!.remove();
    expect(line.innerHTML).toBe(off);
    mounted!.unmount();
    const { page: chat, first } = await open(CHAT);
    // the line with the related services is above the box as well
    expect(first).toContain('Related services');
    expect(chat.querySelector('.article-cta')!.outerHTML).toBe(first);
    chat.querySelector('.article-chat')!.remove();
    expect(chat.innerHTML).toBe(off);
  });

  it('an article without a calculator of its topic has no line', async () => {
    row.translation_id = '00000000-0000-4000-8000-000000000000';
    expect((await open(TOOLS)).page.innerHTML).not.toContain('/tools/');
  });
});
