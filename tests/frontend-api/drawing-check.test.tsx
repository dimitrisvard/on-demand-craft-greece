// The free drawing check in React (roadmap WP 10.1): the 404 page while off, the result, text from a drawing as text, the
// state at the cap with the quote form as the way out, the mail with its unticked box, and the hand-over to the form.
import { createElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { Formik, useFormikContext } from 'formik';
import { act, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (_k: string, d?: string) => d ?? _k }),
}));
vi.mock('@/pages/NotFound', () => ({ default: () => createElement('p', { id: 'nf' }, 'not found') }));

import DrawingPrefill from '@/components/quote-form/DrawingPrefill';
import { checkedDrawing, checkTokenFor, dropCheckedDrawing, offerDrawingAgain } from '@/components/quote-form/drawingVisit';
import { gradeFromText, materialsForProcess } from '@/components/quote-form/quoteOptions';
import type { FormValues } from '@/components/quote-form/types';
import { resetSiteFlags } from '@/lib/siteFlags';
import { resetTools, toolLinks } from '@/lib/tools';
import ToolPage from '@/pages/ToolPage';
import { drawingCheckText } from '../../middleware/drawing-check/i18n';
import { LANGUAGES } from '../../middleware/types';
import { CHECK_MARKETING_VERSION, type CheckAnswer } from '../../workers/shared/src/business/drawing-check';

const t = drawingCheckText('en');
const ANSWER: CheckAnswer = {
  v: 1, token: 'A'.repeat(43),
  result: {
    is_drawing: true, read: [{ id: 'material', text: '<b onclick=x>1.4301</b>', state: 'sure' }, { id: 'units', code: 'mm', state: 'check' }],
    missing: [{ code: 'scale', state: 'sure' }, { code: 'projection', state: 'check' }], price: [],
    prefill: { material: '1.4301', quantity: 12, thickness_mm: 2, tolerance: 'iso2768-m' },
  },
};
let mounted: Mounted | null = null;
let posts: Array<{ url: string; body: unknown }>;

beforeEach(() => { resetSiteFlags(); resetTools(); dropCheckedDrawing(); });
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  document.querySelectorAll('meta[name="mh-drawing-check"]').forEach((m) => m.remove());
});
const settle = async (): Promise<void> => {
  for (let i = 0; i < 100 && (i < 10 || document.querySelector('main[aria-busy]')); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
};
async function open(on: boolean, answer: (url: string) => Response = () => jsonResponse(200, ANSWER)): Promise<HTMLElement> {
  posts = [];
  stubFetch((call) => {
    if (call.url === '/api/site-flags') return jsonResponse(200, { v: 1, flags: on ? { 'site.drawing_check': {} } : {} });
    if (!call.url.startsWith('/api/drawing-check')) return jsonResponse(200, { v: 1, live: [], rates: [] });
    posts.push({ url: call.url, body: (call as unknown as { body: unknown }).body });
    return answer(call.url);
  });
  const Where = () => createElement('p', { id: 'form' }, useLocation().pathname);
  mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: ['/en/tools/drawing-check'] }, createElement(Routes, null,
    createElement(Route, { path: '/:lang/tools/:slug', element: createElement(ToolPage) }), createElement(Route, { path: '*', element: createElement(Where) })))));
  await settle();
  return mounted.container;
}
const drawing = () => new File(['%PDF-1.7'], 'part.pdf', { type: 'application/pdf' });
async function drop(c: HTMLElement, file: File): Promise<void> {
  const input = c.querySelector('#check-file') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
  await settle();
}
const button = (c: HTMLElement, name: string) => [...c.querySelectorAll('button')].find((b) => b.textContent === name);
const press = async (b: Element | undefined) => { await act(async () => { (b as HTMLElement).click(); }); await settle(); };

describe('the page', () => {
  it('off: the 404 page, no menu link', async () => {
    const c = await open(false);
    expect(c.querySelector('#nf')).not.toBeNull();
    expect(toolLinks('en')).toEqual([]);
  });

  it('shows both lists as text, "please check", and that it is a first check', async () => {
    const c = await open(true);
    expect(c.textContent).toContain(t.ui.privacy);
    await drop(c, drawing());
    expect(posts[0].url).toBe('/api/drawing-check?lang=en');
    const result = c.querySelector('#result') as HTMLElement;
    for (const s of [t.ui.firstCheck, t.points.scale, t.labels.projection + t.ui.pleaseCheck, t.ui.priceNone, '<b onclick=x>1.4301</b>']) expect(result.textContent).toContain(s);
    expect(result.querySelector('b')).toBeNull();
    expect(document.activeElement?.textContent).toBe(t.ui.missingTitle);
  });

  it('at the cap: a clear message and the quote form with the file, without a token', async () => {
    const c = await open(true, () => jsonResponse(503, { error: 'month_cap' }));
    const file = drawing();
    await drop(c, file);
    expect(c.querySelector('[role="alert"]')?.textContent).toContain(t.errors.cap);
    await press([...c.querySelectorAll('[role="alert"] button')][0]);
    expect(c.querySelector('#form')?.textContent).toBe('/en/quote');
    expect(checkedDrawing()).toEqual({ file, check: null });
    expect(checkTokenFor([file])).toBeNull();
  });

  it('refuses another kind of file and a too large one without sending it', async () => {
    const c = await open(true);
    await drop(c, new File(['x'], 'part.step'));
    expect(c.querySelector('[role="alert"]')?.textContent).toContain(t.errors.file_type);
    const big = drawing();
    Object.defineProperty(big, 'size', { value: 50_000_000 });
    await drop(c, big);
    expect(c.querySelector('[role="alert"]')?.textContent).toContain(t.errors.too_large);
    expect(posts).toEqual([]);
  });

  it('the mail: the news box is not ticked, a bad address is not sent', async () => {
    const c = await open(true, (url) => jsonResponse(200, url.endsWith('/mail') ? { ok: true } : ANSWER));
    await drop(c, drawing());
    const box = c.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(box.checked).toBe(false);
    await press(button(c, t.ui.send));
    expect(posts).toHaveLength(1);
    expect(c.textContent).toContain(t.errors.email);
    await act(async () => typeInto(c.querySelector('#check-email') as HTMLInputElement, 'ada@example.com'));
    await press(button(c, t.ui.send));
    expect(JSON.parse(String(posts[1].body))).toEqual({ token: ANSWER.token, email: 'ada@example.com', marketing: false });
    expect(c.querySelector('[role="status"]')?.textContent).toBe(t.ui.mailSent);
  });
});

describe('the hand-over', () => {
  it('opens the form with the file and the read values as suggestions; the token goes only with that file', async () => {
    const c = await open(true);
    const file = drawing();
    await drop(c, file);
    await press(button(c, t.ui.quote));
    expect(c.querySelector('#form')?.textContent).toBe('/en/quote');
    let parts: FormValues['parts'] = [];
    const Spy = () => { parts = useFormikContext<FormValues>().values.parts; return null; };
    const form = await render(createElement(Formik as never, { initialValues: { parts: [] }, onSubmit: () => undefined } as never, createElement('div', null, createElement(DrawingPrefill), createElement(Spy))));
    await settle();
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ files: [file], quantity: 12, thickness: '2', tolerance: 'iso2768-m' });
    expect(parts[0].materialSubtype).toBeTruthy();
    expect([checkTokenFor([file]), checkTokenFor([drawing()]), checkedDrawing()]).toEqual([ANSWER.token, null, null]);
    await form.unmount();
    // "Start over": the drawing goes into the empty form again, unless the visitor had taken it out.
    offerDrawingAgain([drawing()]);
    expect(checkedDrawing()).toBeNull();
    offerDrawingAgain([file]);
    parts = [];
    const again = await render(createElement(Formik as never, { initialValues: { parts: [] }, onSubmit: () => undefined } as never, createElement('div', null, createElement(DrawingPrefill), createElement(Spy))));
    await settle();
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ files: [file], quantity: 12 });
    expect(checkTokenFor([file])).toBe(ANSWER.token);
    await again.unmount();
  });

  it('a listed grade is found by its whole designation only', () => {
    expect(gradeFromText('EN AW-6082 T6')?.materialSubtype).toBe(gradeFromText('6082')?.materialSubtype);
    expect(gradeFromText('1.4301')).not.toBeNull();
    for (const s of ['', '1.43', '60820', 'steel', 'approved']) expect(gradeFromText(s), s).toBeNull();
    expect(materialsForProcess('cnc-milling').length).toBeGreaterThan(0);
  });
});

it('a changed text of the news box needs a new version', async () => {
  const digest = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  expect([CHECK_MARKETING_VERSION, await digest(LANGUAGES.map((lang) => drawingCheckText(lang).ui.marketing).join('\n'))]).toEqual(['drawing_check_marketing_v1', '79af298641e2f191']);
});
