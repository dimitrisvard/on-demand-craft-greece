// What an answer of a model says about us (roadmap WP 9.3). Pure. The answer is untrusted text: it is searched, counted and
// cleaned here, never followed and never shown as it came.
//
// Rules
//   - Named = the name "Microns Hub" (one space, a hyphen, or written together) or the address micronshub.eu, as whole words.
//     Written apart, both words need their capital letters: "10 microns hub runout" is a measure. "micron", "microns",
//     "Micron Hub" and "micronshub.com" are not us.
//   - Position = our place in the list of recommended companies, from 1; null when only the text names us.
//   - Other companies: at most MAX_NAMES names, letters, digits and a few signs only, no address or telephone number; not checked to exist.
//   - The excerpt has at most EXCERPT_MAX characters, around our name when it is there, without mail addresses and telephone numbers.

export const MAX_NAMES = 10;
export const NAME_MAX = 60;
export const EXCERPT_MAX = 300;

const EDGE_BEFORE = '(?<![\\p{L}\\p{N}])';
const EDGE_AFTER = '(?![\\p{L}\\p{N}])';
const APART = new RegExp(`${EDGE_BEFORE}(?:Microns[ -]Hub|MICRONS[ -]HUB)${EDGE_AFTER}`, 'u');
// Another ending than .eu is another company.
const TOGETHER = new RegExp(`${EDGE_BEFORE}micronshub(?:\\.eu|(?!\\.[a-z]{2}))${EDGE_AFTER}`, 'iu');

/** At least nine digits and separators in a row, as 01.23.45.67.89, +49 30 1234 5678 or (030) 123-4567. */
const PHONE = /\+?\d[\d ().\/-]{7,}\d/g;

/** One line without control and invisible characters. */
const plain = (text: string): string => text.normalize('NFKC').replace(/[\p{Cf}]/gu, '').replace(/[\p{Cc}\s]+/gu, ' ').replace(/[\u2010-\u2012]/g, '-').trim();

/** Where the text names us, or -1. */
export function namedAt(text: string): number {
  const at = [APART, TOGETHER].map((re) => plain(text).search(re)).filter((i) => i >= 0);
  return at.length > 0 ? Math.min(...at) : -1;
}

export const namesUs = (text: string): boolean => namedAt(text) >= 0;

/** A company name fit to be stored, or null. */
export function cleanName(raw: string): string | null {
  const text = plain(raw);
  if (/@|:\/\/|www\./i.test(text)) return null;
  const name = text.replace(PHONE, ' ').replace(/[^\p{L}\p{M}\p{N} .,&'’+()/-]/gu, '').replace(/ +/g, ' ').trim().slice(0, NAME_MAX).trim();
  return /\p{L}/u.test(name) && name.length >= 2 ? name : null;
}

export function excerptOf(answer: string): string {
  const text = plain(answer);
  const at = namedAt(answer);
  const from = at > EXCERPT_MAX / 2 ? at - EXCERPT_MAX / 2 : 0;
  // Removed before the cut: half an address would not be recognised.
  const hide = (t: string): string => t.replace(/[^\s@]+@[^\s@]+/g, '[address]').replace(PHONE, '[number]');
  return hide(from === 0 ? text : text.slice(text.lastIndexOf(' ', from) + 1)).slice(0, EXCERPT_MAX).trim();
}

export interface Reading {
  named: boolean;
  position: number | null;
  competitors: string[];
  excerpt: string;
}

export function readAnswer(a: { answer: string; companies: readonly string[] }): Reading {
  const place = a.companies.findIndex(namesUs);
  const others = new Map<string, string>();
  for (const raw of a.companies) {
    const name = namesUs(raw) ? null : cleanName(raw);
    if (name && !others.has(name.toLowerCase()) && others.size < MAX_NAMES) others.set(name.toLowerCase(), name);
  }
  return { named: place >= 0 || namesUs(a.answer), position: place >= 0 ? place + 1 : null, competitors: [...others.values()], excerpt: excerptOf(a.answer) };
}
