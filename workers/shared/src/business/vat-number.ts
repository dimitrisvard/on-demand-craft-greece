// The form of VAT numbers, before the EU register (VIES) is asked (roadmap WP 8.2). Pure.
//
//   readVatNumber(given, country)   what a customer wrote and the country of his invoice address, as one of
//     eu         a member state (or Northern Ireland, XI) and the right form: number 'DE123456789' can be looked up
//     outside    not in the register: United Kingdom, Switzerland, Norway, Iceland, Liechtenstein, any country outside the EU
//     bad_form   it cannot be a number of that country
//     missing    nothing was written
//
// Rules
//   - Spaces, dots, dashes and strokes do not count, nor does small or large writing. GR is written EL, as the register does.
//   - The letters in front decide, those of Great Britain, Switzerland and Norway included. Without them (or when they do not
//     fit) the country of the invoice address does: the loose forms of France and the Netherlands would take "GB123456789".
//   - The register has no numbers of Great Britain since 2021 (prefix GB); Northern Ireland has its own prefix XI.
//   - The forms follow the table of the Commission for the register (VIES, questions and answers). That page needs a
//     browser and could not be read when this was written: compare it when a right number is refused. No check digits:
//     whether a number exists is the question for the register.
//   - A result says something about the text only. Nothing here or later changes a price or a VAT rate.

import { countryKey } from './fit-score';

/** What follows the two letters, by member state. */
export const VAT_FORMS: Readonly<Record<string, RegExp>> = Object.freeze({
  AT: /^U\d{8}$/,
  BE: /^[01]\d{9}$/,
  BG: /^\d{9,10}$/,
  CY: /^\d{8}[A-Z]$/,
  CZ: /^\d{8,10}$/,
  DE: /^\d{9}$/,
  DK: /^\d{8}$/,
  EE: /^\d{9}$/,
  EL: /^\d{9}$/,
  ES: /^(?:[A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])$/,
  FI: /^\d{8}$/,
  FR: /^[A-Z0-9]{2}\d{9}$/,
  HR: /^\d{11}$/,
  HU: /^\d{8}$/,
  IE: /^(?:\d[A-Z0-9+*]\d{5}[A-Z]|\d{7}[A-Z]{1,2})$/,
  IT: /^\d{11}$/,
  LT: /^(?:\d{9}|\d{12})$/,
  LU: /^\d{8}$/,
  LV: /^\d{11}$/,
  MT: /^\d{8}$/,
  NL: /^[A-Z0-9+*]{12}$/,
  PL: /^\d{10}$/,
  PT: /^\d{9}$/,
  RO: /^\d{2,10}$/,
  SE: /^\d{12}$/,
  SI: /^\d{8}$/,
  SK: /^\d{10}$/,
  XI: /^(?:\d{9}|\d{12}|GD\d{3}|HA\d{3})$/,
});

/** Prefixes of numbers that are in no EU register. */
const OUTSIDE = /^(?:GB|CHE|CH|NO|IS|LI)(?=[A-Z0-9]*\d)/;
/** The whole form of such a number (Norway MVA, Switzerland MWST and the like behind it): no national form is tried on it. */
const CLEARLY_OUTSIDE = /^(?:GB(?:\d{9}|\d{12})|CHE\d{9}|NO\d{9})[A-Z]*$/;
/** What people and forms write when there is none. */
const NONE = new Set(['', 'NA', 'NONE', 'NO', 'NULL', '0']);
export const VAT_MAX = 40;

export type VatNumber =
  | { kind: 'eu'; country: string; number: string }
  | { kind: 'outside'; country: string | null }
  | { kind: 'bad_form'; country: string | null }
  | { kind: 'missing' };

const member = (code: string): string | null => {
  const c = code === 'GR' ? 'EL' : code;
  return Object.prototype.hasOwnProperty.call(VAT_FORMS, c) ? c : null;
};

function fits(country: string, rest: string): string | null {
  // Belgian numbers got a zero in front in 2005; many letterheads still show the nine digits.
  const r = country === 'BE' && /^\d{9}$/.test(rest) ? `0${rest}` : rest;
  return VAT_FORMS[country].test(r) ? `${country}${r}` : null;
}

export function readVatNumber(given: unknown, country: unknown): VatNumber {
  const text = (typeof given === 'string' ? given : '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}+*]/gu, '');
  if (NONE.has(text)) return { kind: 'missing' };
  const key = typeof country === 'string' && country.trim() !== '' ? countryKey(country) : '';
  const home = member(key);
  const code = /^[A-Z]{2}$/.test(key) ? key : null;
  if (text.length > VAT_MAX) return { kind: 'bad_form', country: home ?? code };

  const prefix = member(text.slice(0, 2));
  const own = prefix ? fits(prefix, text.slice(2)) : null;
  if (prefix && own) return { kind: 'eu', country: prefix, number: own };
  const national = home && !CLEARLY_OUTSIDE.test(text) ? fits(home, text) : null;
  if (home && national) return { kind: 'eu', country: home, number: national };
  if (prefix) return { kind: 'bad_form', country: prefix };
  const outside = OUTSIDE.exec(text);
  if (outside) return { kind: 'outside', country: outside[0].slice(0, 2) };
  if (key !== '' && !home) return { kind: 'outside', country: code };
  return { kind: 'bad_form', country: home };
}

/** States of table order_vat_checks. */
export type VatState = 'pending' | 'valid' | 'invalid' | 'bad_form' | 'outside' | 'missing' | 'unanswered';

/** Somebody has to look at these before the invoice is written. */
export const VAT_FLAGGED: readonly VatState[] = ['invalid', 'bad_form', 'unanswered'];

/** The same for one order: also while the register is asked again after a question without an answer, for the invoice may be
 *  written meanwhile. The mark goes by itself when the answer is "valid". */
export const vatFlagged = (v: { state: VatState; attempts: number }): boolean => VAT_FLAGGED.includes(v.state) || (v.state === 'pending' && v.attempts > 0);

/** For staff (the dashboard is English). */
export const VAT_STATE_LABELS: Readonly<Record<VatState, string>> = Object.freeze({
  pending: 'Not checked yet: the EU register has not answered. It is asked again by itself.',
  valid: 'Valid in the EU register (VIES)',
  invalid: 'Not valid in the EU register (VIES)',
  bad_form: 'Cannot be a VAT number of this country',
  outside: 'Not checked: the country is not in the EU register',
  missing: 'No VAT number given',
  unanswered: 'Not checked: the EU register did not answer for several days',
});
