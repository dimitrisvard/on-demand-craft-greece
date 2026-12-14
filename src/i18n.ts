import i18n, { type BackendModule, type ReadCallback, type TFunction } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { URL_SLUGS } from './i18n-url-slugs';

// Locales are loaded on demand (rebuild Phase 2, item 10). Each language is its own chunk
// (`import.meta.glob` without `eager`), so a visitor downloads only the active language plus
// English, the fallback. Before this, all 14 catalogues (about 2.3 MB of JSON) sat in the
// entry chunk on every page.
export const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'] as const;
export type Language = (typeof LANGUAGES)[number];

const loaders = import.meta.glob<{ default: Record<string, unknown> }>('./locales/*/translation.json');

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

export function loadLocale(lang: string): Promise<Record<string, unknown>> {
  const load = loaders[`./locales/${lang}/translation.json`];
  if (!load) return Promise.reject(new Error(`No locale for ${lang}`));
  return load().then((m) => m.default);
}

const lazyLocaleBackend: BackendModule = {
  type: 'backend',
  init() {},
  read(language: string, _namespace: string, callback: ReadCallback) {
    loadLocale(language).then(
      (data) => callback(null, data as never),
      (err) => callback(err, false),
    );
  },
};

// Routes that never carry a language prefix (same list as the LanguageProvider): the saved
// preference decides the language there.
const NON_LANGUAGE_PREFIXES = ['/dashboard', '/customer', '/partner', '/login', '/register', '/reset-password',
  '/customers', '/partners', '/calendar', '/products', '/rfq', '/orders'];

// The decision the LanguageProvider makes after the first render, taken before it so the right
// catalogue is loaded first and no other language (or raw key) is painted.
export function detectInitialLanguage(pathname: string, saved: string | null): Language {
  const first = pathname.split('/')[1];
  const isNonLanguageRoute = NON_LANGUAGE_PREFIXES.some((p) => pathname.startsWith(p));
  if (!isNonLanguageRoute && isLanguage(first)) return first;
  if (isLanguage(saved)) return saved;
  return 'en';
}

function readSavedLanguage(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem('preferred-language') : null;
  } catch {
    return null;
  }
}

const initialLanguage: Language =
  typeof window !== 'undefined' ? detectInitialLanguage(window.location.pathname, readSavedLanguage()) : 'en';

// A visitor who opens a page without a language prefix (portal, sign-in) on a browser that has no saved
// preference gets English only as a guess. The mark below says so, until a language is chosen or a /{lang}
// page is opened; the customer portal then takes the language of the customer's latest request instead.
const GUESSED_KEY = 'mh-language-guessed';
export function languageWasGuessed(pathname: string, saved: string | null): boolean {
  return !isLanguage(saved) && !isLanguage(pathname.split('/')[1]);
}
export function isLanguageGuessed(): boolean {
  try { return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(GUESSED_KEY) === '1'; } catch { return false; }
}
export function clearLanguageGuess(): void {
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(GUESSED_KEY); } catch { /* storage blocked */ }
}
if (typeof window !== 'undefined') {
  try {
    if (languageWasGuessed(window.location.pathname, readSavedLanguage())) sessionStorage.setItem(GUESSED_KEY, '1');
  } catch { /* storage blocked */ }
}

// Resolves once the active language and English are loaded; main.tsx waits for it before the
// first render. Later language switches keep showing the current language until the new
// catalogue has arrived (i18next only switches after loading), so nothing suspends.
export const i18nReady: Promise<unknown> = i18n
  .use(lazyLocaleBackend)
  .use(initReactI18next)
  .init({
    lng: initialLanguage,
    fallbackLng: 'en',
    supportedLngs: [...LANGUAGES],
    load: 'languageOnly',
    ns: ['translation'],
    defaultNS: 'translation',
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  })
  .catch((err) => {
    // A failed chunk load must not leave the page blank: render with the inline English defaults.
    console.error('[i18n] locale load failed', err);
  });

// Keep <html lang> in step with the visible language (WCAG 3.1.1); the shell ships lang="en".
i18n.on('languageChanged', (lng) => {
  if (typeof document !== 'undefined' && isLanguage(lng)) document.documentElement.lang = lng;
});
if (typeof document !== 'undefined') document.documentElement.lang = initialLanguage;

/**
 * Translation function for URL slugs (`url_slug_*` keys) of any language, loaded or not.
 * Use it instead of `i18n.getFixedT(lang)` when building or reversing a URL in another language
 * (language switcher, redirects, alternates): that catalogue may not be downloaded yet.
 */
export function getSlugT(lang: string): TFunction {
  const table = URL_SLUGS[lang] ?? {};
  const fn = (key: string | string[], options?: { defaultValue?: string } | string) => {
    const k = Array.isArray(key) ? key[0] : key;
    if (table[k]) return table[k];
    if (typeof options === 'string') return options;
    return options?.defaultValue ?? k;
  };
  return fn as unknown as TFunction;
}

export default i18n;
