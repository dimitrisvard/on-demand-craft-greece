// Does a text hold the customer: an address, a phone number or his name? For texts that go to a partner (partner-cost.ts) and
// for a quote shared with a colleague (quote-share.ts). Pure, and without other files but web-address.ts, because the RPCs load it.

import { DOMAIN } from './web-address';

const LEGAL_FORM_RE = /[\s,]+(?:gmbh(?:\s*&\s*co\.?\s*kg)?|ag|kg|ug|bv|b\.v\.|nv|n\.v\.|sarl|s\.a\.r\.l\.|sas|srl|s\.r\.l\.|spa|s\.p\.a\.|sl|s\.l\.|sa|s\.a\.|ltd\.?|limited|llc|inc\.?|ab|as|a\/s|aps|oy|oyj|kft|zrt|s\.r\.o\.|a\.s\.|sp\.\s*z\s*o\.?\s*o\.?|lda|ike|epe|ae)$/i;

function words(text: string): string {
  return ` ${text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
}

/** Last names that are ordinary words of a part text ("RAL 9005 schwarz"); alone they are not taken for a person. */
const PART_WORDS = new Set('stahl eisen kupfer silber gold blech metall schwarz weiss weiß grau grün gruen blau braun roth steel iron copper silver metal black white grey gray green blue brown sharp short long round flat cross'.split(' '));

/** No real name is longer. Customers write these fields themselves, in any length, and every text is searched for them. */
const NAME_MAX = 200;

/** The names of a customer that a partner text must not hold: the company, also without its legal form, the full name of
 *  the contact, and his last name alone from 4 letters on. A short company name without its legal form and a last name out
 *  of PART_WORDS are left out: they may be ordinary words. */
export function customerNames(c: { company?: string | null; first_name?: string | null; last_name?: string | null }): string[] {
  const [company, first, last] = [c.company, c.first_name, c.last_name].map((n) => (n ?? '').trim().slice(0, NAME_MAX).trim());
  const core = company.replace(LEGAL_FORM_RE, '').trim();
  const contact = first && last ? `${first} ${last}` : '';
  const alone = last.replace(/[^\p{L}]/gu, '').length >= 4 && !PART_WORDS.has(last.toLowerCase()) ? last : '';
  return [...new Set([company, core.length >= 6 ? core : '', contact, alone])].filter((n) => words(n).trim().length >= 3);
}

const DATE_RE = /(?<![\d./-])\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2}(?![\d./-]*\d)/g;
// A national phone number: a 0 before another digit, not inside a number or after a decimal point.
const NATIONAL_RE = /(?<![\p{L}\d.,]|\d[/-])0[1-9][\d ()/.-]{5,}\d/gu;

/** 8 digits or more in groups, or 10 in one piece: a shorter single piece is more likely a drawing number. */
function hasNationalNumber(text: string): boolean {
  for (const m of text.replace(DATE_RE, ' ').matchAll(NATIONAL_RE)) {
    const digits = m[0].replace(/\D/g, '').length;
    if (digits >= (digits === m[0].length ? 10 : 8)) return true;
  }
  return false;
}

/** Why a text may not go to a partner, or null: an e-mail address, a web address, a phone number or the customer's name.
 *  A help for staff, not a proof: a national number without a leading 0, or a name spelled another way, is not found. */
export function customerDataIn(text: string, names: readonly string[]): 'contact' | 'name' | null {
  const t = text.normalize('NFKC');
  if (/[^\s@]@[^\s@]+\.[a-z]{2,}/i.test(t) || /\bhttps?:\/\/|\bwww\.\S/i.test(t) || DOMAIN.test(t)) return 'contact';
  // An international phone number: + or 00, a country code (never 0, so '+0.1/-0.05' stays a tolerance), 9 digits or more.
  // Not the 00 inside a material number: 'E-Cu58 / 2.0060 / 2.0065'.
  for (const m of t.matchAll(/(?:\+|(?<!\d[.,])\b00)\s*[1-9][\d\s()/.-]{7,}/g)) if (m[0].replace(/\D/g, '').length >= 9) return 'contact';
  if (hasNationalNumber(t)) return 'contact';
  const plain = words(t);
  return names.some((n) => plain.includes(words(n))) ? 'name' : null;
}

/** A prefilled text without what customerDataIn() refuses; staff see the result and may add to it. */
export function withoutCustomerData(text: string, names: readonly string[]): string {
  return text
    .split('\n')
    .filter((line) => customerDataIn(line, names) === null)
    .join('\n')
    .trim();
}
