// Where the website assistant stands (src/components/chat/chatPages.ts, roadmap WP 3.3), against the server's rule.
import { chatMarker, chatPlacement } from '@/components/chat/chatPages';

afterEach(() => { document.head.innerHTML = ''; });

describe('chatPlacement', () => {
  it.each([
    // path, all, articles, services
    ['/en/blog/thin-walls', 'article', 'article', null],
    ['/fi/blogi/sein%C3%A4m%C3%A4t', 'article', 'article', null],
    ['/en/services', 'launcher', null, 'launcher'],
    ['/en/services/cnc-machining', 'launcher', null, 'launcher'],
    ['/en/services/cnc-machining/cnc-milling', 'launcher', null, 'launcher'],
    ['/en/materials', 'launcher', null, 'launcher'],
    ['/en', 'launcher', null, null],
    ['/de/blog', 'launcher', null, null],
    ['/en/about', 'launcher', null, null],
    ['/en/tools', 'launcher', null, null],
    ['/de/tools/blechgewicht-berechnen', 'launcher', null, null],
    ['/en/tools/materials-table', 'launcher', null, null],
    ['/de/tools/preisrahmen', 'launcher', null, null],
    ['/en/tools/drawing-check', 'launcher', null, null],
    ['/en/tools/bend-data', 'launcher', null, null],
    ['/en/tools/unknown', null, null, null],
    // a form that asks a safety question: neither the assistant nor the quote popup
    ['/en/replacement-parts', null, null, null],
    ['/en/quote', null, null, null],
    ['/en/quote/success', null, null, null],
    ['/en/privacy-policy', null, null, null],
    ['/cs/zasady-ochrany-osobnich-udaju', null, null, null],
    ['/en/login', null, null, null],
    ['/dashboard/leads', null, null, null],
    ['/customer/orders', null, null, null],
    ['/', null, null, null],
    ['/en/blog/%E0%A4%A', null, null, null],
  ])('%s', (path, all, articles, services) => {
    expect([chatPlacement(path, 'all'), chatPlacement(path, 'articles'), chatPlacement(path, 'services')]).toEqual([all, articles, services]);
    expect(chatPlacement(path, null)).toBeNull();
  });
});

describe('chatMarker', () => {
  it('off without the mark; an unknown value never means more pages', () => {
    expect(chatMarker()).toBeNull();
    for (const [v, pages] of [['all', 'all'], ['services', 'services'], ['articles', 'articles'], ['x', 'articles'], ['', 'articles']]) {
      document.head.innerHTML = `<meta name="mh-chat" content="${v}">`;
      expect(chatMarker()).toBe(pages);
    }
  });
});
