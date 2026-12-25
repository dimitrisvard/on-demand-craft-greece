// The description of a directory listing (roadmap WP 6.3): what the model may use, and what is refused afterwards.
//
// Rules
//   - The model gets FACTS and nothing else about the company. Each line stands in docs/rebuild/FACTS.md as confirmed
//     (a test compares them) or is a choice of our own quote form. F-18 (a quote within 24 hours) is left out: the filter
//     of the website refuses every number of hours or days, and a listing stays online for years.
//   - Refused: a wrong length, a link or address, any number (years, staff, sizes, tolerances; "3D" is a word), and
//     whatever the claim filter of the website refuses (certificates, delivery times, partners, prices, guarantees), a
//     founding year, staff count or delivery time in words, and a ranking ("leading").
//   - What a directory asks for and nobody has confirmed stands on the card as "fill in yourself" (FILL_IN).

import { hasUnconfirmedClaim, splitSentences } from '../../../../middleware/labels/claimFilter';
import type { Directory } from './list';

export const FACTS = [
  { source: 'F-17', text: 'Microns Hub is a direct manufacturer: we make your parts ourselves in Heraklion.' },
  { source: 'F-19', text: 'Microns Hub holds no certificate of any kind; do not mention certificates at all.' },
  { source: 'quote form', text: 'On its website a customer can ask for a quote for CNC milling, CNC turning, sheet metal parts, laser cutting, 3D printing in plastics and injection moulding.' },
  { source: 'address', text: 'Heraklion is on Crete, in Greece, in the European Union.' },
] as const;

/** Fields most registration forms have and FACTS.md does not confirm. */
export const FILL_IN = 'legal name, VAT and register number, street address, phone, contact person, e-mail, founding year, number of employees, delivery times';

const LENGTH = { min: 200, max: 900 };

/** Pure: the length the text must have for this directory. */
export function lengthFor(d: Pick<Directory, 'min_chars' | 'max_chars'>): { min: number; max: number } {
  const min = d.min_chars ? d.min_chars + 60 : LENGTH.min;
  const max = Math.min(d.max_chars ?? Infinity, Math.max(LENGTH.max, min + 500));
  return { min: Math.min(min, max), max };
}

export const LISTING_PROBLEMS = {
  length: 'it did not have the asked length',
  link: 'it held a link or an address',
  number: 'it held a number',
  claim: 'it held a claim nobody has confirmed (certificate, delivery time, speed, partner, price, guarantee, age, staff or rank)',
  brand: 'it did not name Microns Hub',
  markup: 'it held formatting signs',
} as const;
export type ListingProblem = keyof typeof LISTING_PROBLEMS;

const LINK = /https?:|www\.|@|\b[\p{L}\d-]+\.(?:eu|com|net|org|gr|de|fr|se|nl|online)\b/iu;
/** Age, staff, rank and speed in words, in the languages of the list (en, de, fr, nl, sv). */
const BOAST = /(?<![\p{L}])(?:founded|established|since|decades?|years|gegründet|seit|jahrzehnt\p{L}*|jahren?|fondée?|depuis|décennies?|années|ans|opgericht|sinds|decennia|jaren|jaar|grundat|grundades|sedan|årtionden|år|employees|staff of|mitarbeiter\p{L}*|salariés|employés|medewerkers|werknemers|anställda|leading|leader|best|number one|führende\p{L}*|marktführer|beste[nrs]?|premier|meilleure?s?|toonaangevende?|ledande|marknadsledande|bästa|days?|hours?|weeks?|fast|fastest|quick|quickly|express|tagen?|stunden|wochen|schnell\p{L}*|jours?|heures?|semaines?|rapides?|rapidement|délais courts|dagen|uur|uren|weken|snel|snelle|dagar|timmar|veckor|snabb\p{L}*)(?![\p{L}])/iu;

/** Plain text of a model answer: one or more paragraphs. */
export function cleanListing(text: string): string {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function listingProblems(text: string, length: { min: number; max: number }): ListingProblem[] {
  const out: ListingProblem[] = [];
  if (text.length < length.min || text.length > length.max) out.push('length');
  if (LINK.test(text)) out.push('link');
  if (/\p{N}/u.test(text.replace(/(?<![\p{L}\p{N}])3D(?![\p{L}\p{N}])/giu, ''))) out.push('number');
  if (BOAST.test(text) || text.split('\n').flatMap(splitSentences).some((s) => hasUnconfirmedClaim(s))) out.push('claim');
  if (!text.includes('Microns Hub')) out.push('brand');
  if (/[*#<>_`|]|^\s*[-•]/mu.test(text)) out.push('markup');
  return out;
}
