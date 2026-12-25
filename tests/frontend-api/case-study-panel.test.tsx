// "Case study" of an order (src/components/shared/CaseStudyPanel.tsx, roadmap WP 7.4): nothing while the flag is off and
// nothing was asked, a consent that can always be taken back, and the requests of the buttons. The function is a stub.
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import CaseStudyPanel from '@/components/shared/CaseStudyPanel';
import { act, flush, render, type Mounted } from './helpers';

const ORDER = '50000000-0000-4000-8000-000000000001';
const NONE = { name: false, logo: false, photos: false, quantity: false, lead_time: false };
const study = { status: 'asked', reason: null, draft: null, permissions: NONE, customer_name: 'Example GmbH', text_version: 'case_study_test.fr', asked_at: '2026-12-01T10:00:00Z', answered_at: null, published_at: null, withdrawn_at: null, without_photos: false, photos: [], article: null };
let mounted: Mounted | null = null;
let calls: Array<{ url: string; method: string; body: unknown }>;
let answers: Array<{ status?: number; body: unknown }>;

beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    const a = answers.shift() ?? { status: 404, body: {} };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
  });
  vi.stubGlobal('confirm', () => true);
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

async function open(...list: typeof answers) {
  answers = list;
  mounted = await render(createElement(MemoryRouter, null, createElement(CaseStudyPanel, { orderId: ORDER })));
  await flush(20);
  return mounted.container;
}
const button = (c: HTMLElement, text: string) => Array.from(c.querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
const click = async (el: Element | undefined) => {
  await act(async () => (el as HTMLElement).click());
  await flush(20);
};

describe('CaseStudyPanel', () => {
  it('renders nothing while switched off without a study, or when the function refuses', async () => {
    expect((await open({ body: { enabled: false, study: null } })).innerHTML).toBe('');
    await mounted?.unmount();
    expect((await open({ status: 403, body: { error: 'forbidden' } })).innerHTML).toBe('');
  });

  it('records a written answer with exactly the ticks', async () => {
    const c = await open({ body: { enabled: true, study } }, { body: { enabled: true, study: { ...study, status: 'agreed', permissions: { ...NONE, quantity: true } } } });
    await click(button(c, 'Record an answer'));
    const boxes = Array.from(c.querySelectorAll('[role="checkbox"]'));
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(Array(5).fill('false'));
    await click(boxes[3]);
    await click(button(c, 'He agreed'));
    expect(calls[1]).toEqual({ url: '/functions/v1/case-study', method: 'POST', body: { order_id: ORDER, action: 'record_yes', ...NONE, quantity: true } });
    expect(c.textContent).toContain('Do not name this customer');
    expect(button(c, 'Draft without photos')).toBeTruthy();
  });

  it('switched off: a published study can still be withdrawn, and nothing else', async () => {
    const published = { ...study, status: 'published', published_at: '2026-12-10T10:00:00Z', article: { slug: 'case-study-x' } };
    const c = await open({ body: { enabled: false, study: published } }, { body: { enabled: false, study: { ...study, status: 'withdrawn', withdrawn_at: '2026-12-11T10:00:00Z' } } });
    expect(Array.from(c.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual(['Withdraw consent']);
    expect(c.querySelector('a[href="/en/blog/case-study-x"]')).toBeTruthy();
    await click(button(c, 'Withdraw consent'));
    expect(calls[1].body).toEqual({ order_id: ORDER, action: 'withdraw' });
    expect(c.textContent).toContain('offline');
  });

  it('a refusal is said in a sentence', async () => {
    const c = await open({ body: { enabled: true, study: null } }, { status: 409, body: { error: 'already_asked' } });
    await click(button(c, 'Do not ask this customer'));
    expect(c.querySelector('[role="alert"]')?.textContent).toBe('The customer has been asked already.');
  });
});
