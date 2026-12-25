// The checks of a case study before a person sees it, and again on the text he approved (roadmap WP 7.4). Pure.
//
// Rules
//   - Refused whatever the source: a link or address, a price or currency, a quotation, a contact person or the customer
//     without his written yes to the name, a sentence the claim filter of the website refuses, and every number that is
//     not one of the facts the customer allows (so neither the quantity nor the lead time slips in without a yes).
//   - Of a drafted text also: subjects the facts say nothing about (UNSAID).
//   - The lines of facts are written by code (facts.ts). They are taken out before the check when they are word for word
//     the allowed ones, because the lead time in them would otherwise read as a promise.

import { hasUnconfirmedClaim, splitSentences } from '../../../../middleware/labels/claimFilter';
import { customerDataIn } from '../../../shared/src/business/partner-cost';
import { ADDRESS, CURRENCY_CODE, LINK, PRICE, SHORT_ADDRESS } from '../reddit-replies/check';

export const TITLE_MIN = 15;
export const TITLE_MAX = 80;
export const TEXT_MIN = 120;
export const TEXT_MAX = 1_600;
/** The whole draft with the facts, also after an edit. */
export const BODY_MAX = 6_000;

/** Problem -> what the second attempt is told. */
export const STUDY_PROBLEMS = {
  length: 'the title or the text was too short or too long',
  link: 'it contained a link, an address or a phone number',
  price: 'it contained a price or a currency',
  quotation: 'it contained quotation marks',
  name: 'it named a person or a customer',
  claim: 'it contained a promise, a time, a percentage, a certificate, a comparison or another claim that is not in the facts',
  number: 'it contained a number that is not in the facts',
  unsaid: 'it spoke about something the facts do not say (tolerances, finish, inspection, use of the parts, satisfaction)',
} as const;
export type StudyProblem = keyof typeof STUDY_PROBLEMS;

const QUOTATION = /["\u201c\u201d\u201e\u201f\u00ab\u00bb\u2039\u203a]|(?<![\p{L}\p{N}])['\u2018\u201a][^'\u2019]{3,}['\u2019](?![\p{L}])/u;
const UNSAID = /(?<!\p{L})(?:toleranc\w*|precis\w*|accura\w*|coat\w*|anodi[sz]\w*|galvani[sz]\w*|paint\w*|polish\w*|inspect\w*|measur\w*|test(?:ed|ing|s)?|qualit\w*|satisf\w*|happy|pleased|delighted|recommend\w*|prototyp\w*|assembl\w*|industr\w*|automotive|aerospace|medical|machine builder|deadline|on time|fast\w*|quick\w*|cheap\w*|cost\w*|sav(?:ed|ings?)|drawings?|CAD|challeng\w*)(?!\p{L})/iu;

const numbersIn = (text: string): string[] => text.match(/\d+(?:[.,]\d+)*/g) ?? [];

export interface StudyCheck {
  title: string;
  text: string;
  /** The allowed fact lines (factLines()). */
  facts: readonly string[];
  /** Names that must not appear. */
  forbidden: readonly string[];
  /** The text comes from the model. */
  drafted?: boolean;
}

export function studyProblems(c: StudyCheck): StudyProblem[] {
  const own = new Set(c.facts);
  const text = c.text.split('\n').filter((l) => !own.has(l.trim())).join('\n').trim();
  const all = `${c.title}\n${text}`;
  const out: StudyProblem[] = [];
  const [min, max] = c.drafted ? [TEXT_MIN, TEXT_MAX] : [1, BODY_MAX];
  if (c.title.trim().length < TITLE_MIN || c.title.length > TITLE_MAX || /\n/.test(c.title) || text.length < min || text.length > max) out.push('length');
  const data = customerDataIn(all, c.forbidden);
  if ([LINK, ADDRESS, SHORT_ADDRESS].some((re) => re.test(all)) || data === 'contact') out.push('link');
  if (PRICE.test(all) || CURRENCY_CODE.test(all)) out.push('price');
  if (QUOTATION.test(all)) out.push('quotation');
  if (data === 'name') out.push('name');
  if (all.split('\n').flatMap(splitSentences).some((s) => hasUnconfirmedClaim(s))) out.push('claim');
  const allowed = new Set(c.facts.flatMap(numbersIn));
  if (numbersIn(all).some((n) => !allowed.has(n))) out.push('number');
  if (c.drafted && UNSAID.test(all)) out.push('unsaid');
  return out;
}

/** Plain text of a model answer: one paragraph per line, no control characters, no markup. */
export function cleanText(text: string): string {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/^[#>*-]+ */gm, '')
    .replace(/\n{2,}/g, '\n\n')
    .trim();
}
