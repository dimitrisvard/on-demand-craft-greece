// fix-slugs review: React's TranslatedRouteMatcher sends the two renamed service addresses
// (/pl/uslugi/obrobka-bluzy, /hu/szolgaltatasok/frccsnyomas) to the new ones on client navigation, query string and
// hash kept, the same target as the Worker's 301 (middleware/slugs.ts renamedServiceRedirectTarget).
// Globals: describe/it/expect/vi (tests/frontend-api/vitest.config.mjs).
import { createElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { flush, render } from './helpers';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ i18n: { language: 'pl' }, t: (k: string) => k }),
}));
vi.mock('@/contexts/LanguageContext', () => ({
  // Any path reverse-translates to no route, so a non-redirected address renders the 404 page, not a real page.
  useLanguage: () => ({ getEnglishPath: () => '/no-such-route' }),
}));

import TranslatedRouteMatcher from '@/components/TranslatedRouteMatcher';

function Where() {
  const loc = useLocation();
  return createElement('output', { id: 'where' }, loc.pathname + loc.search + loc.hash);
}

async function landOn(entry: string): Promise<string> {
  const mounted = await render(
    createElement(
      HelmetProvider,
      null,
      createElement(
        MemoryRouter,
        { initialEntries: [entry] },
        createElement(Where),
        createElement(
          Routes,
          null,
          createElement(Route, { path: '/:lang/:slug/:subslug', element: createElement(TranslatedRouteMatcher) }),
          createElement(Route, { path: '*', element: null }),
        ),
      ),
    ),
  );
  await flush();
  const text = document.getElementById('where')?.textContent ?? '';
  mounted.unmount();
  return text;
}

describe('renamed service addresses on client navigation', () => {
  it('old Polish and Hungarian addresses go to the new ones, query and hash kept', async () => {
    expect(await landOn('/pl/uslugi/obrobka-bluzy?utm_source=x#faq')).toBe('/pl/uslugi/obrobka-blach?utm_source=x#faq');
    expect(await landOn('/hu/szolgaltatasok/frccsnyomas')).toBe('/hu/szolgaltatasok/froccsontes');
  });

  it('the new addresses stay where they are', async () => {
    expect(await landOn('/pl/uslugi/obrobka-blach')).toBe('/pl/uslugi/obrobka-blach');
    expect(await landOn('/hu/szolgaltatasok/froccsontes')).toBe('/hu/szolgaltatasok/froccsontes');
  });
});
