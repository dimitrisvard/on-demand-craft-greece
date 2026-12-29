// The first picture of a page (browser test of 29 Dec 2026, remark 6: for some seconds a page without header and menu). The HTML
// of the server brings the header, React draws the same one at the same place, and the text of the server stays until the page
// itself is there. Compared: what a visitor sees and what a click does, element by element, in all 14 languages.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, flush, render, type Mounted } from './helpers';
import type { Lang } from '../../middleware/types';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, isAdmin: () => false, isPartner: () => false, isCustomer: () => false }) }));
const site = vi.hoisted(() => ({ tenant: null as { contactPhone: string } | null }));
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ tenant: site.tenant }) }));
vi.mock('@/integrations/supabase/client', () => import('./mocks/supabase-client'));

import i18n, { i18nReady } from '@/i18n';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { SiteHeader } from '@/design/components/SiteHeader';
import { renderFirstHeader } from '../../middleware/renderers/firstHeader';
import { rewriteHtml, rewriteNotFoundHtml } from '../../middleware/inject';
import { localizedPath } from '../../middleware/slugs';
import { LANGUAGES } from '../../middleware/types';

let mounted: Mounted | null = null;
beforeAll(() => i18nReady);
beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => undefined); });
afterEach(async () => { await mounted?.unmount(); mounted = null; document.body.innerHTML = ''; });

async function reactHeader(path: string): Promise<HTMLElement> {
  await mounted?.unmount();
  window.history.replaceState(null, '', path);
  await act(async () => { await i18n.changeLanguage(path.split('/')[1]); });
  mounted = await render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(LanguageProvider, null, createElement(SiteHeader))));
  await flush();
  return mounted.container.querySelector<HTMLElement>('.mh.contents')!;
}
const dom = (html: string): HTMLElement => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild as HTMLElement; };

/** Every element of a header: its kind, its classes, its words, its name. */
function outline(root: Element): string[] {
  return [...root.querySelectorAll('*')].map((el) => {
    const drawing = el.closest('svg');
    if (drawing) return el === drawing ? `svg ${[...drawing.classList].filter((c) => !c.startsWith('lucide')).join(' ')} ${[...drawing.children].map((c) => c.tagName + [...c.attributes].map((a) => a.value).join()).join()}` : '';
    // A panel button of React is a link in the HTML of the server; what only one of them can have is left out.
    const cls = [...el.classList].filter((c) => !['no-underline', 'transition-colors', 'duration-200', 'hover:text-white', 'hover:underline', 'underline-offset-4'].includes(c)).sort().join(' ');
    const name = ['BUTTON', 'A', 'SPAN'].includes(el.tagName) ? '*' : el.tagName;
    return [name, cls, el.textContent!.replace(/\s+/g, ''), (el.hasAttribute('aria-haspopup') ? '' : el.getAttribute('aria-label')) ?? ''].join('|'); // the language switch: only a word there
  }).filter(Boolean);
}

it.each([...LANGUAGES])('%s: the header of the server is the header of React', async (lang) => {
  const l = lang as Lang;
  for (const page of ['homepage', 'services-index', 'contact'] as const) {
    const path = localizedPath(l, page);
    const real = await reactHeader(path);
    const first = dom(renderFirstHeader(l, { path }));
    expect(outline(first), path).toEqual(outline(real));
    const links = (root: Element) => [...root.querySelectorAll('a')].map((a) => `${a.textContent!.trim()} ${decodeURI(a.getAttribute('href')!)} ${a.getAttribute('hreflang') ?? ''} ${a.getAttribute('aria-current') ?? ''}`);
    const own = links(first);
    for (const link of links(real).filter((x) => !x.includes('#main'))) expect(own, path).toContain(link);
  }
}, 60_000);

it('the header stays as it is when the row of our own site arrives, whose number has no spaces; a tenant has its own number', async () => {
  const number = async (contactPhone: string) => {
    site.tenant = { contactPhone };
    try {
      return [...(await reactHeader('/en')).querySelectorAll('a[href^="tel:"]')].map((a) => `${a.textContent} ${a.getAttribute('href')}`);
    } finally {
      site.tenant = null;
    }
  };
  const ours = [...dom(renderFirstHeader('en')).querySelectorAll('a[href^="tel:"]')].map((a) => `${a.textContent} ${a.getAttribute('href')}`);
  expect(await number('+306970077401')).toEqual(ours);
  expect(await number('+30 2810 000 000')).toEqual(['+30 2810 000 000 tel:+302810000000']);
});

it('the page that is open is marked in the menu, also at a translated address', async () => {
  const marked = (root: Element) => [...root.querySelectorAll('nav [class*="!text-mh-teal"]')].map((e) => e.textContent!.trim());
  for (const [path, entry] of [['/it/servizi', 'Lavorazioni'], ['/en/services/cnc-machining', 'Capabilities'], ['/en/industries', 'Industries'], ['/en/blog', 'Resources'], ['/en/about', 'Company'], ['/en/materials', 'Materials'], ['/en', undefined]] as const) {
    const want = entry ? [entry] : [];
    expect([path, marked(await reactHeader(path)), marked(dom(renderFirstHeader(path.slice(1, 3) as Lang, { path })))]).toEqual([path, want, want]);
  }
}, 60_000);

describe('in the page', () => {
  const shell = '<!DOCTYPE html><html lang="en"><head><title>x</title></head><body>\n<div id="root"></div></body></html>';
  const input = { meta: { title: 'T', description: 'D', ogType: 'website', image: '/i.png' } as never, lang: 'it' as Lang, canonicalPath: '/it/servizi', hreflangTags: '', bodyHtml: '<h1>Uno</h1><p>da $1 a $10, $& e $`</p>' };

  it('it stands before the text, once, on pages and on the not-found page, and not without a text', () => {
    const headerHtml = renderFirstHeader('it');
    for (const html of [rewriteHtml(shell, { ...input, headerHtml }), rewriteNotFoundHtml(shell, { ...input, title: 'T', description: 'D', headerHtml })]) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      expect([...doc.body.children].map((e) => e.id || e.tagName)).toEqual(['mh-first-header', 'seo-content', 'SCRIPT', 'root']);
      expect(doc.querySelectorAll('header')).toHaveLength(1);
      // An amount of money in an article is not a pattern.
      expect(doc.querySelector('#seo-content p')?.textContent).toBe('da $1 a $10, $& e $`');
    }
    expect(rewriteHtml(shell, { ...input, bodyHtml: undefined, headerHtml })).not.toContain('mh-first-header');
  });

  it('header and text go in the moment React has drawn, and not before', async () => {
    const doc = new DOMParser().parseFromString(rewriteHtml(shell, { ...input, headerHtml: renderFirstHeader('it') }), 'text/html');
    document.body.innerHTML = doc.body.innerHTML;
    new Function(doc.querySelector('body > script')!.textContent!)();
    const shown = () => ['mh-first-header', 'seo-content'].map((id) => document.getElementById(id)!.style.display);
    expect(shown()).toEqual(['', '']);
    document.getElementById('root')!.append(document.createElement('div'));
    await new Promise((r) => setTimeout(r));
    expect(shown()).toEqual(['none', 'none']);
  });

  it('with the call button its words stand in the place of the number', () => {
    expect(renderFirstHeader('en', { call: true })).toContain('Call us now');
    expect(renderFirstHeader('en', { call: true })).not.toContain('tel:');
    expect(renderFirstHeader('en')).toContain('tel:');
  });
});

it('a wide table of the text scrolls in itself, or a phone would draw the page and its header smaller', () => {
  // The rule for all tables of the site is "display: table !important" with at least 600px (src/styles/blog-content.css).
  const css = readFileSync('src/design/first-paint.css', 'utf8');
  expect(css).toMatch(/:is\(#seo-content, \.mh-server-copy\) :where\(table\) \{ display: block !important; width: auto !important; min-width: 0; [^}]*overflow-x: auto/);
});

describe('while the page itself loads', () => {
  it('the text of the server stays on the page that was loaded first; another page has its own placeholder', async () => {
    document.body.innerHTML = '<article id="seo-content"><h1>Servizi</h1></article>';
    window.history.replaceState(null, '', '/it/servizi');
    vi.resetModules();
    const [{ captureServerContent }, { default: PagePlaceholder }, { MemoryRouter: Router }] = await Promise.all([import('@/lib/serverContent'), import('@/components/PagePlaceholder'), import('react-router-dom')]);
    captureServerContent();
    const show = async (path: string) => {
      await mounted?.unmount();
      mounted = await render(createElement(Router, { initialEntries: [path] }, createElement(PagePlaceholder, null, createElement('i', null, 'wait'))));
      return mounted.container.innerHTML;
    };
    expect(await show('/it/servizi')).toBe('<main id="main" class="mh-server-copy" aria-busy="true"><h1>Servizi</h1></main>');
    expect(await show('/it/contatti')).toBe('<i>wait</i>');
  });

  it('every page that waits for its texts or its data uses it', () => {
    const files = import.meta.glob<string>(['../../src/pages/*.tsx', '../../src/pages/content/*.tsx', '../../src/components/TranslatedRouteMatcher.tsx', '../../src/components/content/*.tsx'], { eager: true, query: '?raw', import: 'default' });
    const bare = Object.entries(files).filter(([, code]) => code.split('\n').some((line) => /min-h-\[\d+vh\]" aria-busy|<ContentSkeleton \/>|>Loading\.\.\.<\/div>\}>/.test(line) && !line.includes('<PagePlaceholder>')));
    expect(bare.map(([file]) => file)).toEqual(['../../src/components/content/ContentSkeleton.tsx']);
  });
});
