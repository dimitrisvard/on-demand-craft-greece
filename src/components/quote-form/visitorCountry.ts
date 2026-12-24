// Country of the quote form while quote.no_account is on (roadmap WP 2.1): the visitor's country as the site sees it
// (GET /api/visitor-country), otherwise the country of the page language. Always one of the countries of the form, as
// the English name the form stores, or '' when neither says anything (an English page and an unknown country).
import { countries } from './countries';

const BY_LANGUAGE: Readonly<Record<string, string>> = {
  de: 'DE', fr: 'FR', es: 'ES', it: 'IT', nl: 'NL', pl: 'PL', pt: 'PT', sv: 'SE', da: 'DK', fi: 'FI', nb: 'NO', hu: 'HU', cs: 'CZ',
};

export const VISITOR_COUNTRY_URL = '/api/visitor-country';
const TIMEOUT_MS = 3000;

export function countryFor(visitorCode: unknown, language: string): string {
  const name = (code: unknown): string => countries.find((c) => c.code === code)?.name ?? '';
  return name(visitorCode) || name(BY_LANGUAGE[language.slice(0, 2).toLowerCase()]);
}

/** The country to start the form with. Never throws; after three seconds the page language decides. */
export async function guessCountry(language: string): Promise<string> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(VISITOR_COUNTRY_URL, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: abort.signal });
    const body = res.ok ? ((await res.json()) as { country?: unknown } | null) : null;
    return countryFor(body?.country, language);
  } catch {
    return countryFor(null, language);
  } finally {
    clearTimeout(timer);
  }
}
