// The last check of a drafted Reddit reply before a person sees it (roadmap WP 6.5). Pure.
//
// Rules
//   - A reply answers the question and nothing else: no link or address, no user or subreddit name, not our name, no
//     first person (it would say something about who writes), and no sentence the claim filter of the website refuses
//     (middleware/labels/claimFilter.ts: certificates, delivery times, prices, promises; FACTS.md).
//   - That filter knows euro prices only; other currencies are refused here.
//   - One problem refuses the whole text: a reply with a sentence cut out can say something wrong.
//   - The check prefers a refusal to a miss. The word lists cover English and the common languages of the site; the
//     prompt forbids the same things in every language, and the owner reads each text.

import { hasUnconfirmedClaim, splitSentences } from '../../../../middleware/labels/claimFilter';

export const REPLY_MIN = 40;
export const REPLY_MAX = 1_800;

/** Problem -> what the second attempt is told. */
export const REPLY_PROBLEMS = {
  length: 'it was empty, too short or too long',
  link: 'it contained a link, an address, a user name or a subreddit',
  brand: 'it named a company',
  first_person: 'it used the first person or said something about the writer',
  claim: 'it contained a price, a time, a percentage, a certificate, a guarantee, a company, a platform or a supplier network',
} as const;
export type ReplyProblem = keyof typeof REPLY_PROBLEMS;

export const LINK = /https?:|www\.|\]\(|@|(?<![\p{L}\p{N}])\/?[ru]\/\w/iu;
/** name.ending with any ending of letters; the names of CAD and drawing files are none. */
export const ADDRESS = /[\p{L}\p{N}-]{2,}\.(?!(?:step|stp|iges|igs|dxf|dwg|stl|pdf|sldprt|ipt|prt)(?![\p{L}\p{N}/]))\p{L}{2,}(?![\p{L}\p{N}])/iu;
/** One letter before the dot: only known endings, because of abbreviations such as "p.ej". */
export const SHORT_ADDRESS = /(?<![\p{L}\p{N}.])[\p{L}\p{N}]\.(?:com|net|org|eu|io|co|ai|app|dev|me)(?![\p{L}\p{N}])/iu;
export const CURRENCY_CODE = /(?<![\p{L}\p{N}])(?:USD|EUR|GBP|CHF|PLN|SEK|DKK|NOK|HUF|CZK)(?![\p{L}])|\d(?:USD|EUR|GBP|CHF)(?![\p{L}])/u;
/** Money: a sign, a currency by name, or a number with a word that also means something else. */
export const PRICE = /[$£€¥]|(?<![\p{L}])(?:dollars?|dólar(?:es)?|euros?|euroa|bucks|quid|zł|złotych|forint|kč)(?![\p{L}])|\d\s?(?:pounds?(?!\s+(?:of|per\s+square)(?![\p{L}]))|pence|cents?|kr|kronor|kroner)(?![\p{L}])/iu;
const BRAND = /microns?[\s-]*hub/iu;
/** Lower case or capitalised, never upper case: US, EU and UNS are no pronouns. */
const PRONOUNS = [
  'we', 'my', 'our', 'ours', 'us', 'me', 'mine', 'myself', 'ourselves',
  'ich', 'wir', 'mich', 'mir', 'uns', 'mein', 'meine', 'meinen', 'meiner', 'unser', 'unsere', 'unseren', 'unserer',
  'je', 'nous', 'notre', 'mon', 'yo', 'nosotros', 'nuestro', 'nuestra', 'nuestros', 'nuestras', 'io', 'noi', 'nostro', 'nostra', 'mio', 'mia',
  'ik', 'wij', 'onze', 'mijn', 'eu', 'nós', 'nosso', 'nossa', 'meu', 'minha', 'nasz', 'nasza', 'nasze', 'mój',
  'jag', 'jeg', 'vi', 'vår', 'våra', 'vores', 'vårt', 'minä', 'meidän', 'minun', 'náš', 'naše', 'cégünk', 'εγώ', 'εμείς',
];
const FIRST_PERSON = new RegExp(`(?<![\\p{L}\\p{N}])(?:${PRONOUNS.map((w) => `[${w[0]}${w[0].toUpperCase()}]${w.slice(1)}`).join('|')})(?![\\p{L}\\p{N}])|(?<![\\p{L}])[Jj]['’](?=\\p{L})`, 'u');
/** The English I, but not "Type I", "Grade I", "I-beam" or "I/O". */
const ENGLISH_I = /(?<!(?:[Tt]ype|[Cc]lass|[Gg]rade|[Gg]roup|[Pp]art|[Ll]evel)\s)(?<![\p{L}\p{N}/.-])I(?![\p{L}\p{N}/.-])/u;
const AS_A = /(?<![\p{L}])as an? (?:\p{L}+ ){0,3}(?:machinist|engineer|manufacturer|welder|fabricator|supplier|shop owner|customer|designer)(?![\p{L}])/iu;

/** Plain text of a model answer. */
export function cleanReply(text: string): string {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function replyProblems(text: string): ReplyProblem[] {
  const out: ReplyProblem[] = [];
  if (text.length < REPLY_MIN || text.length > REPLY_MAX) out.push('length');
  if ([LINK, ADDRESS, SHORT_ADDRESS].some((re) => re.test(text))) out.push('link');
  if (BRAND.test(text)) out.push('brand');
  if (FIRST_PERSON.test(text) || ENGLISH_I.test(text) || AS_A.test(text)) out.push('first_person');
  if (PRICE.test(text) || CURRENCY_CODE.test(text) || text.split('\n').flatMap(splitSentences).some((s) => hasUnconfirmedClaim(s))) out.push('claim');
  return out;
}
