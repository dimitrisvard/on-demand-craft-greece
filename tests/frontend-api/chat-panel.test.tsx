// The box of the website assistant (src/components/chat/, roadmap WP 3.3) with a stubbed server: off = nothing; answers as
// text; links from fields only; contact step; focus; quote card.
import { readdirSync, readFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { LANGUAGES } from '../../middleware/types';
import { chatContactText } from '../../workers/shared/src/business/chat-contact';
import { usePageCorner } from '@/lib/pageCorner';
import { resetSiteFlags } from '@/lib/siteFlags';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted, type RecordedCall } from './helpers';

const tenant = vi.hoisted(() => ({ isTenantSubdomain: false, isCustomDomain: false }));
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => tenant }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_: string, d: string) => d, i18n: { language: lang } }), initReactI18next: { type: '3rdParty', init() {} } }));
let lang = 'en';

import ChatArticleSlot from '@/components/chat/ChatArticleSlot';
import ChatLauncherSlot from '@/components/chat/ChatLauncherSlot';
import QuotePopupSlot from '@/components/quote-popup/QuotePopupSlot';
import { safePath } from '@/lib/safePath';
import { askQuestion, sseReader, type ChatEvent } from '@/components/chat/chatApi';

const EN = JSON.parse(readFileSync('src/components/chat/texts/en.json', 'utf8')) as Record<string, string>;
const TOKEN = 'T'.repeat(43);
const sse = (events: Array<[string, unknown]>): Response => {
  const text = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');
  const bytes = new TextEncoder().encode(text);
  // Pieces of 5 bytes: no event and no letter arrives whole.
  return new Response(new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 5) c.enqueue(bytes.slice(i, i + 5)); c.close(); } }), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
};
const ANSWER: Array<[string, unknown]> = [
  ['start', { session: TOKEN, turns_left: 19 }],
  ['text', { text: 'Walls bend <img src=x onerror=alert(1)> [link](https://evil.example) [1].' }],
  ['text', { text: 'Größe zählt.' }],
  ['sources', { sources: [{ n: 1, title: 'Thin <b>walls</b>', url: '/en/blog/walls' }, { n: 2, title: 'Evil', url: '//evil.example' }, { n: 3, title: 'Evil', url: 'javascript:alert(1)' }] }],
  ['closing', { text: 'Upload your drawing.', url: '/en/quote' }],
  ['done', { outcome: 'answered' }],
];

// Loaded once, so that no test waits for a first import.
beforeAll(async () => {
  await Promise.all([import('@/components/chat/ChatPanel'), import('@/components/quote-popup/QuotePopup'), import('@/components/chat/texts').then((m) => Promise.all(['en', 'de'].map(m.loadChatTexts)))]);
});

let mounted: Mounted | null = null;
let flagValue: Record<string, unknown>;
let on: boolean;
let post: (call: RecordedCall, n: number) => Response | Promise<Response>;
let suggestions: string[];
let flagsHeld: Promise<void> | undefined;
let calls: RecordedCall[];
const posts = (): Array<Record<string, unknown>> => calls.filter((c) => c.method === 'POST').map((c) => JSON.parse(c.body ?? '{}') as Record<string, unknown>);

beforeEach(() => {
  lang = 'en';
  tenant.isTenantSubdomain = false;
  flagValue = { pages: 'all' };
  on = true;
  suggestions = [];
  flagsHeld = undefined;
  post = () => sse(ANSWER);
  resetSiteFlags();
  localStorage.setItem('cookie_consent_choice', 'all');
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-test');
  document.head.innerHTML = '<meta name="mh-chat" content="all">';
  let n = 0;
  calls = stubFetch(async (call) => {
    if (call.url === '/api/site-flags') await flagsHeld;
    if (call.url === '/api/site-flags') return jsonResponse(200, { v: 1, flags: on ? { 'agent.chat': flagValue } : {} });
    if (call.method === 'GET') return jsonResponse(200, { v: 1, questions: suggestions });
    return post(call, n++);
  }).calls;
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  localStorage.clear();
  document.head.innerHTML = '';
  vi.useRealTimers();
});

const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await act(async () => { await flush(10); }); };
/** Waits until something is true; the test that follows says what is wrong when it never is. */
const until = async (ok: () => boolean): Promise<void> => {
  for (let i = 0; i < 500 && !ok(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  await settle();
};
const show = async (path: string, ...children: ReactElement[]): Promise<HTMLElement> => {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [path], future: { v7_startTransition: true, v7_relativeSplatPath: true } }, ...children));
  await settle();
  return mounted.container;
};
const article = async (path = '/en/blog/walls') => {
  const c = await show(path, createElement(ChatArticleSlot, { key: 'a' }));
  await until(() => c.innerHTML === '' || field(c) !== null);
  return c;
};
const field = (c: HTMLElement) => c.querySelector('textarea') as HTMLTextAreaElement;
const button = (c: HTMLElement, text: string) => [...c.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text) as HTMLButtonElement;
const ask = async (c: HTMLElement, text: string): Promise<void> => {
  await act(async () => { typeInto(field(c), text); });
  await act(async () => { button(c, EN.send).click(); });
  await until(() => !c.textContent!.includes(EN.working));
};

describe('off', () => {
  const nothing = async (): Promise<void> => {
    const c = await show('/en/blog/walls', createElement(ChatArticleSlot, { key: 'a' }), createElement(ChatLauncherSlot, { key: 'b' }));
    expect(c.innerHTML).toBe('');
    expect(calls).toEqual([]);
  };
  it('without the mark of the server: no element, no request', async () => { document.head.innerHTML = ''; await nothing(); });
  it('on the page of a tenant', async () => { tenant.isTenantSubdomain = true; await nothing(); });
  it('in a build without the robot check', async () => { vi.stubEnv('VITE_TURNSTILE_SITE_KEY', ''); await nothing(); });
  it('switched off since the page was made: the block goes away', async () => {
    on = false;
    expect((await article()).innerHTML).toBe('');
  });
  it('restricted to other pages since then', async () => {
    flagValue = { pages: 'services' };
    expect((await article()).innerHTML).toBe('');
  });
});

describe('the box', () => {
  it('says before the first word that an AI answers and links the privacy text; no heading, no answer yet', async () => {
    const c = await article();
    const all = c.textContent ?? '';
    expect(all.indexOf(EN.about)).toBeGreaterThan(-1);
    expect(all.indexOf(EN.about)).toBeLessThan(all.indexOf(EN.label));
    expect(c.querySelector('a[href="/en/privacy-policy"]')).not.toBeNull();
    expect(c.querySelector('h1,h2,h3')).toBeNull();
    expect(c.querySelector('[role=log]')).toBeNull();
    expect(c.querySelector('section')?.getAttribute('aria-labelledby')).toBe(c.querySelector('section p')?.id);
    expect(document.querySelector('script[src*="turnstile"]')).toBeNull();
    expect(posts()).toEqual([]);
  });

  it('shows the answer as text in a log, links only from the fields of the server, focus stays in the field', async () => {
    const c = await article();
    await ask(c, ' How thin? ');
    expect(posts()).toEqual([{ message: 'How thin?', lang: 'en', page: '/en/blog/walls' }]);
    const log = c.querySelector('[role=log]') as HTMLElement;
    expect(log.textContent).toContain('Walls bend <img src=x onerror=alert(1)> [link](https://evil.example) [1]. Größe zählt.');
    expect(log.querySelector('img,b')).toBeNull();
    expect([...log.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/en/blog/walls', '/en/quote']);
    expect(log.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(field(c));
    expect(field(c).value).toBe('');
    await ask(c, 'And steel?');
    expect(posts()[1]).toEqual({ message: 'And steel?', lang: 'en', page: '/en/blog/walls', session: TOKEN });
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toMatch(/TTTT|thin|steel/);
  });

  it('Enter sends, Shift+Enter and an input method do not; empty and too long are not sent', async () => {
    const c = await article();
    const key = (init: KeyboardEventInit) => act(async () => { field(c).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })); });
    await key({});
    await act(async () => { typeInto(field(c), 'x'.repeat(801)); });
    expect(c.querySelector('[role=alert]')?.textContent).toContain('800');
    await key({});
    await act(async () => { typeInto(field(c), 'Why?'); });
    await key({ shiftKey: true });
    await key({ isComposing: true });
    expect(posts()).toEqual([]);
    await key({});
    await until(() => posts().length > 0);
    expect(posts()).toHaveLength(1);
  });

  it.each<[string, () => Response, string, boolean]>([
    ['robot check', () => jsonResponse(403, { error: 'turnstile_failed' }), EN.problem_robot, true],
    ['burst', () => jsonResponse(429, { error: 'rate_limited' }), EN.problem_rate, true],
    ['limit with the words of the server', () => jsonResponse(429, { error: 'session_limit', text: 'You have reached the limit.', url: '/en/quote' }), 'You have reached the limit.', false],
    ['cost cap', () => jsonResponse(503, { error: 'unavailable', text: 'Not available now.', url: '/en/quote' }), 'Not available now.', true],
    ['no answer from the network', () => { throw new TypeError('x'); }, EN.problem_network, true],
    ['an answer that stops', () => sse(ANSWER.slice(0, 2)), EN.problem_interrupted, true],
  ])('%s: says so and keeps the question', async (_, answer, text, kept) => {
    post = answer;
    const c = await article();
    await ask(c, 'How thin?');
    expect(c.querySelector('[role=log]')?.textContent).toContain(text);
    expect(field(c).value).toBe(kept ? 'How thin?' : '');
  });

  it('a page that is not covered has no field any more', async () => {
    post = () => jsonResponse(403, { error: 'page_not_covered' });
    const c = await article();
    await ask(c, 'How thin?');
    expect(c.textContent).toContain(EN.problem_unavailable);
    expect(field(c)).toBeNull();
  });

  it('a conversation that is over starts again by itself, once', async () => {
    const c = await article();
    await ask(c, 'One?');
    post = (_, n) => (n === 1 ? jsonResponse(409, { error: 'session_expired' }) : sse(ANSWER));
    await ask(c, 'Two?');
    expect(posts().map((p) => [p.message, p.session])).toEqual([['One?', undefined], ['Two?', TOKEN], ['Two?', undefined]]);
    expect(c.querySelector('[role=log]')?.textContent).not.toContain(EN.problem_unavailable);
  });

  it('suggested questions: asked with one click, gone after it; left out while the reader already sees the box', async () => {
    suggestions = ['Why do walls bend?', 'Which tool?'];
    const at = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 500 } as DOMRect);
    const c = await article();
    await until(() => calls.some((x) => x.url.startsWith('/api/chat?')));
    expect(button(c, 'Which tool?')).toBeUndefined();
    mounted!.unmount();
    at.mockReturnValue({ top: 5000, bottom: 5400 } as DOMRect);
    const d = await article();
    await until(() => button(d, 'Which tool?') !== undefined);
    expect(calls.filter((x) => x.url.startsWith('/api/chat?')).at(-1)?.url).toBe('/api/chat?page=%2Fen%2Fblog%2Fwalls');
    await act(async () => { button(d, 'Why do walls bend?').click(); });
    await until(() => posts().length > 0);
    expect(posts()[0].message).toBe('Why do walls bend?');
    expect(button(d, 'Which tool?')).toBeUndefined();
    expect(document.activeElement).toBe(field(d));
  });

  it.each([['scrolled to the block', 100, false], ['is still above it', 5000, true]])('suggested questions that are there before the box: the reader %s', async (_, top, shown) => {
    suggestions = ['Which tool?'];
    let release = (): void => {};
    flagsHeld = new Promise((r) => { release = r; });
    const at = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 5000, bottom: 5400 } as DOMRect);
    const c = await show('/en/blog/walls', createElement(ChatArticleSlot, { key: 'a' }));
    await until(() => calls.some((x) => x.url.startsWith('/api/chat?')));
    expect(field(c)).toBeNull();
    at.mockReturnValue({ top, bottom: top + 400 } as DOMRect);
    release();
    await until(() => field(c) !== null);
    expect(button(c, 'Which tool?') !== undefined).toBe(shown);
  });
});

describe('the contact step', () => {
  const withMail: Array<[string, unknown]> = [...ANSWER.slice(0, 5), ['contact', {}], ['done', { outcome: 'answered' }]];
  const mail = (c: HTMLElement) => c.querySelector('input[type=email]') as HTMLInputElement;
  const box = (c: HTMLElement) => c.querySelector('input[type=checkbox]') as HTMLInputElement;

  it.each([['no approved text', undefined, 'en'], ['an unknown text', 'x', 'en'], ['a language without a text', 'chat_contact_v1', 'de']])('hidden: %s', async (_, contact_text, l) => {
    flagValue = { pages: 'all', contact_text };
    lang = l;
    post = () => sse(withMail);
    const c = await article(`/${l}/blog/walls`);
    await act(async () => { typeInto(field(c), 'Write to me'); });
    await act(async () => { (c.querySelector('button[type=submit]') as HTMLButtonElement).click(); });
    await until(() => c.textContent!.includes('Größe'));
    expect(c.querySelector('[role=log]')?.textContent).toContain('Größe');
    expect(mail(c)).toBeNull();
  });

  it('with an approved text: only after the visitor typed an address, box unticked, and nothing is sent without it', async () => {
    flagValue = { pages: 'all', contact_text: 'chat_contact_v1' };
    const c = await article();
    await ask(c, 'How thin?');
    expect(mail(c)).toBeNull();
    post = (call) => (call.body?.includes('contact') ? jsonResponse(200, { ok: true }) : sse(withMail));
    await ask(c, 'Write to me');
    expect(box(c).checked).toBe(false);
    expect(box(c).closest('label')?.textContent).toBe(chatContactText('chat_contact_v1', 'en')!.text);
    await act(async () => { typeInto(mail(c), 'jane@example.test'); });
    await act(async () => { button(c, EN.contact_send).click(); });
    expect(c.querySelector('[role=alert]')?.textContent).toBe(EN.contact_error_consent);
    expect(posts()).toHaveLength(2);
    await act(async () => { box(c).click(); });
    await act(async () => { button(c, EN.contact_send).click(); });
    await until(() => c.textContent!.includes(EN.contact_sent));
    expect(posts()[2]).toEqual({ session: TOKEN, contact: { email: 'jane@example.test', consent: true, text: 'chat_contact_v1.en' } });
    expect(c.textContent).toContain(EN.contact_sent);
  });
});

describe('the button in the corner', () => {
  const launcher = (path = '/en/services') => show(path, createElement(ChatLauncherSlot, { key: 'b' }), createElement(QuotePopupSlot, { key: 'q' }));

  it('waits for the cookie choice, opens with the focus in the field, Escape gives the focus back and keeps the conversation', async () => {
    localStorage.clear();
    const c = await launcher();
    expect(c.innerHTML).toBe('');
    localStorage.setItem('cookie_consent_choice', 'all');
    await act(async () => { await new Promise((r) => setTimeout(r, 1100)); });
    await until(() => button(c, EN.title) !== undefined);
    await act(async () => { button(c, EN.title).click(); });
    const dialog = c.querySelector('[role=dialog]') as HTMLElement;
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(EN.title);
    expect(document.activeElement).toBe(field(c));
    await ask(c, 'How thin?');
    await act(async () => { field(c).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    await settle();
    expect(dialog.hidden).toBe(true);
    expect(document.activeElement).toBe(button(c, EN.title));
    await act(async () => { button(c, EN.title).click(); });
    expect(c.querySelector('[role=log]')?.textContent).toContain('How thin?');
  });

  it('tells the footer while it is on the page, so that it never lies on the last line', async () => {
    const Room = () => createElement('i', null, String(usePageCorner().chatButton));
    const c = await show('/en/services', createElement(ChatLauncherSlot, { key: 'b' }), createElement(Room, { key: 'r' }));
    await until(() => button(c, EN.title) !== undefined);
    expect(c.querySelector('i')?.textContent).toBe('true');
    mounted!.unmount();
    mounted = await render(createElement(Room));
    expect(mounted.container.textContent).toBe('false');
  });

  it('the quote card stays away from a page where the chat was opened, and the button waits beside the card elsewhere', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const c = await launcher('/en/services/cnc-machining');
    await until(() => button(c, EN.title) !== undefined);
    await act(async () => { button(c, EN.title).click(); });
    vi.useFakeTimers();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    vi.useRealTimers();
    await settle();
    expect(c.querySelector('aside')).toBeNull();
    mounted!.unmount();

    vi.useFakeTimers();
    mounted = await render(createElement(MemoryRouter, { initialEntries: ['/en/about'] }, createElement(ChatLauncherSlot, { key: 'b' }), createElement(QuotePopupSlot, { key: 'q' })));
    await act(async () => { await vi.advanceTimersByTimeAsync(7000); });
    vi.useRealTimers();
    await until(() => mounted!.container.querySelector('aside') !== null);
    expect(mounted.container.querySelector('aside')).not.toBeNull();
    expect(button(mounted.container, EN.title)).toBeUndefined();
    await act(async () => { button(mounted!.container, 'Close').click(); });
    expect(button(mounted.container, EN.title)).toBeDefined();
  });
});

describe('the pieces', () => {
  it('every language has every text, with its number', () => {
    const files = readdirSync('src/components/chat/texts').sort();
    expect(files).toEqual([...LANGUAGES].map((l) => `${l}.json`).sort());
    for (const f of files) {
      const t = JSON.parse(readFileSync(`src/components/chat/texts/${f}`, 'utf8')) as Record<string, string>;
      expect(Object.keys(t), f).toEqual(Object.keys(EN));
      for (const [k, v] of Object.entries(t)) {
        expect(v.trim().length, `${f} ${k}`).toBeGreaterThan(0);
        if (f !== 'en.json' && v.length > 14) expect(v, `${f} ${k}`).not.toBe(EN[k]);
      }
      expect(t.too_long).toContain('{n}');
    }
  });

  it('ignores events it does not know and keeps links on the site', () => {
    const seen: ChatEvent[] = [];
    const read = sseReader((e) => seen.push(e));
    read('event: x\ndata: {}\n\nevent: text\ndata: nope\n\nevent: text\ndata: {"text":5}\n\nevent: text\nda');
    read('ta: {"text":"a"}\n\n');
    expect(seen).toEqual([{ event: 'text', text: 'a' }]);
    expect(['/en/quote', '/fi/palvelut/ty%C3%B6st%C3%B6'].map(safePath)).toEqual(['/en/quote', '/fi/palvelut/ty%C3%B6st%C3%B6']);
    for (const bad of ['//x', '/\\x', 'https://x', 'javascript:1', '/a b', '', null]) expect(safePath(bad), String(bad)).toBeNull();
  });

  it('gives up an answer that stalls', async () => {
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => new Response(new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('event: text\ndata: {"text":"a"}\n\n'));
        init.signal!.addEventListener('abort', () => c.error(new Error('aborted')));
      },
    }), { headers: { 'content-type': 'text/event-stream' } }));
    expect(await askQuestion({ message: 'x', lang: 'en', page: '/', session: 's' }, { getToken: async () => null, onEvent: () => {}, signal: new AbortController().signal, stallMs: 30 })).toEqual({ kind: 'interrupted' });
  });
});
