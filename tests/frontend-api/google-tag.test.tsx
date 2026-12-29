// Google Analytics and Google Ads only after "Accept" (browser test of 29 Dec 2026, remarks 5 and 7): nothing is asked of Google
// before, the consent state comes first, "Decline" stops everything and deletes the cookies on every level of the domain, and the
// click id of an ad is not lost on the way to a later "Accept". Every page load is a fresh set of modules here.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { act, flush, render, type Mounted } from './helpers';

vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));

const KEY = 'cookie_consent_choice';
const GRANTED = { analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' };
let mounted: Mounted | null = null;
/** What a page load leaves on window and document; a real one starts without it. */
let listeners: Array<() => void> = [];

beforeEach(() => {
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation(((type: string, fn: () => void, o?: AddEventListenerOptions) => {
      listeners.push(() => target.removeEventListener(type, fn, o));
      add(type, fn, o);
    }) as never);
  }
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/en');
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.useRealTimers();
  listeners.forEach((remove) => remove());
  listeners = [];
  delete (document as unknown as { cookie?: string }).cookie; // the jar of cookieJar()
  document.head.innerHTML = '';
  delete window.gtag;
  delete window.dataLayer;
  delete (window as unknown as Record<string, unknown>)['ga-disable-G-G6T5PMFLRH'];
});

/** A page load: the visit is noted, then the tag is started, as in src/main.tsx. */
async function load(choice?: string) {
  if (choice) localStorage.setItem(KEY, choice);
  vi.resetModules();
  const [tag, visit, consent] = await Promise.all([import('@/lib/googleTag'), import('@/lib/attribution'), import('@/lib/cookieConsent')]);
  visit.captureFirstVisit();
  tag.startGoogleTag();
  const choose = (c: 'accepted' | 'declined', reload = vi.fn()) => { consent.storeCookieChoice(c); visit.applyVisitConsent(); tag.applyGoogleConsent(reload); return reload; };
  return { ...tag, choose };
}
const scripts = () => [...document.querySelectorAll<HTMLScriptElement>('script[src*="google"]')].map((s) => s.src);
const queue = () => ((window.dataLayer ?? []) as ArrayLike<unknown>[]).map((a) => Array.from(a));

/** Google's script has arrived. */
const arrive = () => document.querySelector<HTMLScriptElement>('script[src*="gtag"]')!.dispatchEvent(new Event('load'));

/** Notes every cookie that is written; answers with the given names. */
function cookieJar(names: string[]) {
  const written: string[] = [];
  vi.spyOn(document, 'cookie', 'get').mockReturnValue(names.map((name) => `${name}=1`).join('; '));
  vi.spyOn(document, 'cookie', 'set').mockImplementation((v: string) => { written.push(v); });
  return written;
}

describe('no page holds Google code', () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });

  it('neither the shell nor another static page, and in the app only src/lib/googleTag.ts talks to Google', () => {
    const google = /googletagmanager|google-analytics|googleadservices|doubleclick|\bgtag\b|dataLayer/;
    const pages = ['index.html', ...files('public').filter((f) => f.endsWith('.html'))];
    expect(pages.filter((f) => google.test(readFileSync(f, 'utf8')))).toEqual([]);
    const code = files('src').filter((f) => /\.tsx?$/.test(f) && google.test(readFileSync(f, 'utf8')));
    expect(code).toEqual(['src/lib/googleTag.ts']);
    const server = [...files('middleware'), ...files('workers/site/src')].filter((f) => /\.ts$/.test(f) && google.test(readFileSync(f, 'utf8')));
    expect(server).toEqual([]);
  });
});

describe('before a choice', () => {
  it('nothing is loaded and events wait; "Accept" puts the consent state first, then the tag once, then the events', async () => {
    const g = await load();
    g.googleEvent('quote_popup_shown');
    window.dispatchEvent(new Event('pointerdown'));
    expect([scripts(), window.gtag, window.dataLayer]).toEqual([[], undefined, undefined]);
    g.choose('accepted');
    g.googleEvent('later', { part_count: 2 });
    g.choose('accepted');
    expect(scripts()).toEqual(['https://www.googletagmanager.com/gtag/js?id=AW-17760727501']);
    expect(queue()).toEqual([
      ['consent', 'default', GRANTED], ['js', expect.any(Date)], ['set', 'user_data', null], ['config', 'AW-17760727501'], ['config', 'G-G6T5PMFLRH', { anonymize_ip: false }],
      ['event', 'quote_popup_shown', undefined], ['event', 'later', { part_count: 2 }],
    ]);
  });

  it('"Decline" drops the events that waited; a later "Accept" does not bring them back', async () => {
    const g = await load();
    g.googleEvent('conversion');
    const reload = g.choose('declined');
    g.googleEvent('conversion');
    expect([scripts(), window.dataLayer, reload.mock.calls.length]).toEqual([[], undefined, 0]);
    g.choose('accepted');
    expect(queue().filter((c) => c[0] === 'event')).toEqual([]);
    expect(scripts()).toHaveLength(1);
  });

  it('blocked storage: the click still counts for the page that is open', async () => {
    const blocked = () => { throw new Error('blocked'); };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    const g = await load();
    expect(scripts()).toEqual([]);
    g.choose('accepted');
    expect(scripts()).toHaveLength(1);
  });

  it('a fault in the queue of the tag is not a fault of the page: a stored file stays stored', async () => {
    window.dataLayer = [];
    window.dataLayer.push = () => { throw new Error('an extension'); };
    const g = await load('accepted');
    expect(() => g.googleEvent('conversion')).not.toThrow();
  });
});

describe('a choice of an earlier visit', () => {
  it('accepted: the tag waits for the loaded page or the first touch, and comes once', async () => {
    vi.useFakeTimers();
    const g = await load('accepted');
    g.googleEvent('early');
    expect(scripts()).toEqual([]);
    window.dispatchEvent(new Event('pointerdown'));
    window.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(5000);
    expect(scripts()).toHaveLength(1);
    expect(queue().map((c) => c[0])).toEqual(['consent', 'js', 'set', 'config', 'config', 'event']);
  });

  it.each([['declined'], [undefined]])('%s: nothing is loaded, and the cookies of earlier visits go, on every level of the domain', async (choice) => {
    vi.stubGlobal('location', { ...window.location, href: 'https://www.micronshub.eu/en', hostname: 'www.micronshub.eu', origin: 'https://www.micronshub.eu', pathname: '/en' });
    const google = ['_ga', '_ga_G6T5PMFLRH', '_gid', '_gat_gtag_UA_1', '_gcl_au', '_gcl_aw'];
    const written = cookieJar([...google, 'keep', '_gallery']);
    localStorage.setItem('_gcl_ls', '{}');
    localStorage.setItem('preferred-language', 'de');
    const g = await load(choice);
    window.dispatchEvent(new Event('pointerdown'));
    g.googleEvent('x');
    expect(scripts()).toEqual([]);
    expect(new Set(written.map((w) => w.split('=')[0]))).toEqual(new Set(google));
    for (const name of google) {
      for (const domain of ['', '; domain=www.micronshub.eu', '; domain=micronshub.eu']) expect(written).toContain(`${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`);
    }
    expect([localStorage.getItem('_gcl_ls'), localStorage.getItem('preferred-language')]).toEqual([null, 'de']);
  });
});

describe('consent withdrawn while the tag runs', () => {
  const running = async () => {
    const g = await load();
    g.choose('accepted');
    arrive();
    return g;
  };

  it('the tag gets no more commands, the cookies go, and the page is loaded again without it', async () => {
    const g = await running();
    const written = cookieJar(['_ga', '_gcl_au']);
    const reload = g.choose('declined');
    expect(queue().at(-1)).toEqual(['consent', 'update', Object.fromEntries(Object.keys(GRANTED).map((k) => [k, 'denied']))]);
    const size = queue().length;
    g.googleEvent('conversion');
    window.dataLayer!.push(['what the tag notices itself']);
    expect([queue().length, reload.mock.calls.length, (window as unknown as Record<string, unknown>)['ga-disable-G-G6T5PMFLRH']]).toEqual([size, 1, true]);
    expect(written.length).toBeGreaterThan(0);
  });

  it('in another tab: this one is silent at once and is loaded again at the next change of page, not in the middle of a request', async () => {
    const g = await running();
    const reload = vi.fn();
    g.pageChanged(reload);
    localStorage.setItem(KEY, 'declined');
    g.applyChangedConsent();
    const size = queue().length;
    window.gtag!('event', 'x');
    expect([queue().length, reload.mock.calls.length]).toEqual([size, 0]);
    g.pageChanged(reload);
    expect(reload).toHaveBeenCalledTimes(1);
    // Accepted again there: it speaks again.
    localStorage.setItem(KEY, 'accepted');
    g.applyChangedConsent();
    g.googleEvent('y');
    expect(queue().slice(-2)).toEqual([['consent', 'update', GRANTED], ['event', 'y', undefined]]);
    expect(scripts()).toHaveLength(1);
  });
});

describe('withdrawn in another tab while the script is on its way', () => {
  it('the script finds no commands; accepted again, it gets all of them, consent first', async () => {
    const g = await load();
    g.choose('accepted');
    localStorage.setItem(KEY, 'declined');
    g.applyChangedConsent();
    expect(window.dataLayer).toBeUndefined();
    arrive();
    g.googleEvent('conversion');
    expect(window.dataLayer).toBeUndefined();
    localStorage.setItem(KEY, 'accepted');
    g.applyChangedConsent();
    g.googleEvent('later');
    expect(queue()).toEqual([['consent', 'default', GRANTED], ['js', expect.any(Date)], ['set', 'user_data', null], ['config', 'AW-17760727501'], ['config', 'G-G6T5PMFLRH', { anonymize_ip: false }], ['event', 'later', undefined]]);
    expect(scripts()).toHaveLength(1);
  });
});

describe('staff and partner pages are never measured, also after "Accept"', () => {
  const at = (path: string) => window.history.replaceState(null, '', path);

  it.each(['/dashboard', '/dashboard/requests/1?file=ACME%20bracket.step', '/dashboard/customers?q=anna%40example.test', '/partner/orders/1', '/reset-password?token=x',
    '/login?returnTo=%2Fdashboard%2Frequests%2F1'])('%s: no tag, no event; the next public page loads it', async (path) => {
    at(path);
    const g = await load('accepted');
    window.dispatchEvent(new Event('pointerdown'));
    g.googleEvent('x');
    const reload = vi.fn();
    g.pageChanged(reload);
    expect([scripts(), window.dataLayer, reload.mock.calls.length]).toEqual([[], undefined, 0]);
    at('/en');
    g.pageChanged(reload);
    expect([scripts().length, reload.mock.calls.length]).toEqual([1, 0]);
  });

  it('from a public page with the tag running: silent, and loaded again without it', async () => {
    const g = await load();
    g.choose('accepted');
    arrive();
    at('/dashboard/requests');
    const reload = vi.fn();
    g.pageChanged(reload);
    const size = queue().length;
    window.dataLayer!.push(['what the tag notices itself']);
    expect([queue().length, reload.mock.calls.length]).toEqual([size, 1]);
  });

  it('the quote form of the customer portal is measured, and so is the public site', async () => {
    for (const path of ['/customer/quote', '/en/dashboard-design', '/login']) {
      at(path);
      const g = await load('accepted');
      window.dispatchEvent(new Event('pointerdown'));
      g.googleEvent('conversion');
      expect([path, scripts().length, queue().filter((c) => c[0] === 'event').length]).toEqual([path, 1, 1]);
      document.head.innerHTML = '';
      delete window.dataLayer;
    }
  });
});

describe('the click id of an ad', () => {
  it('is back in the address when the tag is loaded on a later page, and nothing was stored before', async () => {
    window.history.replaceState({ idx: 0 }, '', '/en?gclid=abc_1&utm_source=google&other=1');
    const g = await load();
    window.history.pushState({ idx: 1 }, '', '/en/contact?topic=x');
    expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, '']);
    g.choose('accepted');
    expect([window.location.pathname, window.location.search, window.history.state]).toEqual(['/en/contact', '?topic=x&gclid=abc_1&utm_source=google', { idx: 1 }]);
    // The visitor goes on before the script has arrived: it still finds the click id. Afterwards the address is left alone.
    window.history.pushState({ idx: 2 }, '', '/en/quote');
    g.pageChanged();
    expect(window.location.search).toBe('?gclid=abc_1&utm_source=google');
    arrive();
    window.history.pushState({ idx: 3 }, '', '/en/about');
    g.pageChanged();
    expect(window.location.search).toBe('');
  });

  it('is handed on by a link that loads a whole new page, only while there is no choice', async () => {
    window.history.replaceState(null, '', '/en?gclid=abc_1');
    const g = await load();
    window.history.pushState(null, '', '/en/blog');
    document.body.insertAdjacentHTML('beforeend', '<a id="hash" href="#part">x</a><a id="out" href="https://example.com/">x</a><a id="full" href="/en/about"><b>x</b></a>');
    const stop = (e: Event) => e.preventDefault(); // jsdom cannot navigate
    const click = (sel: string) => { window.addEventListener('click', stop, { once: true }); document.querySelector<HTMLElement>(sel)!.click(); };
    click('#hash');
    click('#out');
    expect(window.location.search).toBe('');
    click('#full b');
    expect(window.location.search).toBe('?gclid=abc_1');
    // The new page: its address has no click id, its referrer has.
    const { campaignOf } = await import('@/lib/attribution');
    expect(campaignOf('https://a.test/en/about', 'https://a.test/en/blog?gclid=abc_1')).toEqual([['gclid', 'abc_1']]);
    expect(campaignOf('https://a.test/en/about', 'https://b.test/?gclid=abc_1')).toEqual([]);
    expect(campaignOf('https://a.test/en/about?gclid=own', 'https://a.test/en/blog?gclid=abc_1')).toEqual([['gclid', 'own']]);
    g.choose('declined');
    window.history.replaceState(null, '', '/en/blog');
    click('#full');
    expect(window.location.search).toBe('');
    document.querySelectorAll('#hash,#out,#full').forEach((a) => a.remove());
  });
});

describe('the banner', () => {
  const show = async () => {
    vi.resetModules();
    const [{ default: Banner }, { usePageTracking }] = await Promise.all([import('@/components/CookieConsentBanner'), import('@/hooks/usePageTracking')]);
    let go: (to: string) => void = () => undefined;
    const Page = () => { usePageTracking(); go = useNavigate(); return createElement(Banner); };
    mounted = await render(createElement(MemoryRouter, null, createElement(Page)));
    await flush();
    return { go: async (to: string) => { await act(async () => go(to)); await flush(); } };
  };
  const press = async (text: RegExp) => { await act(async () => [...document.querySelectorAll('button')].find((b) => text.test(b.textContent ?? ''))!.click()); await flush(); };
  const dialog = () => document.querySelector('[role="dialog"]');

  it('"Accept" loads the tag and "Decline" does not; both close it and are remembered', async () => {
    await show();
    await press(/decline/i);
    expect([localStorage.getItem(KEY), scripts(), dialog()]).toEqual(['declined', [], null]);
    await mounted!.unmount();
    localStorage.clear();
    await show();
    await press(/accept/i);
    expect([localStorage.getItem(KEY), scripts().length, dialog()]).toEqual(['accepted', 1, null]);
  });

  it('a change of page sends no page view of our own: the tag does it', async () => {
    const page = await show();
    await press(/accept/i);
    const size = queue().length;
    await page.go('/en/about');
    expect(queue()).toHaveLength(size);
  });

  it('a choice made in another tab closes it here and applies', async () => {
    await show();
    localStorage.setItem(KEY, 'accepted');
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: KEY })); });
    expect([dialog(), scripts().length]).toEqual([null, 1]);
  });

  it('back to a page that the browser kept as it was: a choice made in between applies there too', async () => {
    const back = async (persisted: boolean) => { await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })); }); };
    await show();
    await back(true); // still no choice
    expect([!!dialog(), scripts().length]).toEqual([true, 0]);
    localStorage.setItem(KEY, 'accepted');
    await back(false); // an ordinary page load
    expect(scripts()).toHaveLength(0);
    await back(true);
    expect([dialog(), scripts().length]).toEqual([null, 1]);
    localStorage.setItem(KEY, 'declined');
    await back(true);
    const size = queue().length;
    window.gtag!('event', 'x');
    expect(queue()).toHaveLength(size);
  });
});

describe('what the visitor is told', () => {
  const locales = readdirSync('src/locales').filter((l) => /^[a-z]{2}$/.test(l));
  it('banner and cookie policy name both services and the banner its cookies in 14 languages, and nobody speaks of a restricted mode any more', async () => {
    const { LEGAL_COPY, cookieTables } = await import('../../middleware/labels/legalLabels');
    expect(locales).toHaveLength(14);
    for (const l of locales) {
      const banner = JSON.parse(readFileSync(`src/locales/${l}/translation.json`, 'utf8')).cookie_consent_message as string;
      const c = LEGAL_COPY[l as keyof typeof LEGAL_COPY].cookie;
      for (const text of [banner, c.analyticsText]) for (const name of ['Google Analytics', 'Google Ads']) expect(text, l).toContain(name);
      // The visitor agrees to cookies, so the question has to say so.
      expect(banner, l).toMatch(/cookie|eväste|informasjonskaps|süti/i);
      expect(c.analyticsRestricted, l).not.toMatch(/restricted mode|eingeschränkten Modus|mode restreint|modo restringido|modalità limitata|beperkte modus|trybie ograniczonym|modo restrito|begränsat läge|begrænset tilstand|rajoitetussa tilassa|begrenset modus|korlátozott módban|omezeném režimu/i);
    }
    const names = cookieTables('en').analytics.map((r) => r.name).join(', ');
    for (const cookie of ['_ga', '_ga_G6T5PMFLRH', '_gcl_au', '_gcl_aw', 'mh_first_visit']) expect(names).toContain(cookie);
  });
});
