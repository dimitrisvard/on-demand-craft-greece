// "Fact check" in the article editor (src/components/blog/FactCheckPanel.tsx, roadmap WP 7.1): nothing without an open
// review, marks at their place, the publish button only without open places, and what each button sends.
import { createElement } from 'react';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } } }));
vi.mock('@/integrations/supabase/data-url', () => ({ dataBaseUrl: () => 'https://data.test' }));
import { act, flush, render, type Mounted } from './helpers';
import FactCheckPanel, { marked } from '@/components/blog/FactCheckPanel';

const point = (id: string, kind: string, text: string, confirmed = false) => ({ id, kind, text, confirmed });
const review = (points: ReturnType<typeof point>[], more = {}) => ({
  article_id: 'a', title: 'T', state: 'checked', error: null, open: points.filter((p) => !p.confirmed).length,
  segments: [{ field: 'title', heading: false, text: 'Thin walls', points: [], proven: [] }, { field: 'content', heading: false, text: 'Walls of 15 mm and 5 mm bend.', points, proven: [{ text: '15 mm', source: 'Material page' }] }], ...more,
});
let answers: Array<{ status?: number; body: unknown }>;
let sent: unknown[];
let mounted: Mounted | null = null;
const onPublished = vi.fn();
const text = () => mounted!.container.textContent ?? '';
const button = (name: RegExp) => [...mounted!.container.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''));
async function show(node = createElement(FactCheckPanel, { articleId: 'a', savedCount: 0, onPublished })) {
  mounted = await render(node);
  await act(async () => { await flush(20); });
}
const click = (name: RegExp) => act(async () => { button(name)!.click(); await flush(20); });

beforeEach(() => {
  sent = [];
  onPublished.mockReset();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe('https://data.test/functions/v1/article-review');
    sent.push(JSON.parse(String(init.body)));
    const a = answers.length > 1 ? answers.shift()! : answers[0];
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
  }));
});
afterEach(() => { mounted?.unmount(); mounted = null; vi.unstubAllGlobals(); });

describe('FactCheckPanel', () => {
  it('shows nothing for an article that needs no release', async () => {
    answers = [{ body: { review: null, can_check: false, can_read_all: false } }];
    await show();
    expect(sent).toEqual([{ op: 'get', article_id: 'a' }]);
    expect(mounted!.container.innerHTML).toBe('');
  });

  it('marks the number at its place, not inside another number, and publishes only without open places', async () => {
    answers = [{ body: { review: review([point('p1', 'number', '5 mm')]), can_check: true, can_read_all: false } }, { body: { review: review([point('p1', 'number', '5 mm', true)]), can_check: true, can_read_all: false } }, { body: { published: true, url: '/en/blog/x', translations: 13 } }];
    await show();
    expect(text()).toContain('1 place needs your eyes');
    expect([...mounted!.container.querySelectorAll('mark')].map((m) => [m.textContent, m.previousSibling?.textContent])).toEqual([['5 mm', 'Walls of 15 mm and ']]);
    expect(button(/Publish article/)!.disabled).toBe(true);
    expect(button(/checked the rest/)).toBeUndefined();
    await click(/I have checked this/);
    expect(sent[1]).toEqual({ op: 'confirm', ids: ['p1'], article_id: 'a' });
    expect(text()).toContain('has a source or your confirmation');
    await click(/Publish article/);
    expect(onPublished).toHaveBeenCalledWith({ published: true, url: '/en/blog/x', translations: 13 });
  });

  it('a check that failed never reads as fine; a refusal of the server is shown', async () => {
    const r = review([point('p', 'not_checked', 'Walls of 15 mm and 5 mm bend.')], { state: 'failed', error: 'llm_http' });
    answers = [{ body: { review: r, can_check: true, can_read_all: true } }, { status: 409, body: { error: 'Look at it again.', code: 'changed_meanwhile' } }, { body: { review: r, can_check: true, can_read_all: true } }];
    await show();
    expect(text()).toContain('The fact check did not finish');
    expect(button(/Publish article/)!.disabled).toBe(true);
    vi.stubGlobal('confirm', () => true);
    await click(/checked the rest myself/);
    expect(sent[1]).toEqual({ op: 'confirm', read_all: true, article_id: 'a' });
    expect(mounted!.container.querySelector('[role="alert"]')?.textContent).toBe('Look at it again.');
  });

  it('text stays text', async () => {
    await show(createElement('p', null, ...marked('<img src=x onerror=1> 5 mm', [point('p', 'number', '5 mm') as never])));
    expect(mounted!.container.querySelector('img')).toBeNull();
    expect(mounted!.container.querySelector('mark')?.textContent).toBe('5 mm');
  });
});
