// The description of a directory listing (roadmap WP 6.3): what the model may use, and what is refused afterwards.
//
// Rules
//   - The model gets FACTS and nothing else about the company. Each line stands in docs/rebuild/FACTS.md as confirmed
//     (a test compares them) or is a choice of our own quote form. F-18 (a quote within 24 hours) is left out: the filter
//     of the website refuses every number of hours or days, and a listing stays online for years.
//   - Refused: a wrong length, a link or address, any number in digits ("3D" is a word) or, from two on, in the words of
//     the text's language, whatever the claim filter of the website refuses (certificates, delivery times, partners,
//     prices, guarantees), and the words of CLAIMS: age, staff, rank, speed, low prices, tolerances, standards and approvals.
//     A list of words catches the usual sentences, not every one: the owner reads the text before he uses it.
//   - The second attempt is told which words were refused.
//   - What a directory asks for and nobody has confirmed stands on the card as "fill in yourself" (FILL_IN).

import { hasUnconfirmedClaim, splitSentences } from '../../../../middleware/labels/claimFilter';
import type { Lang } from '../../../../middleware/types';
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
  number: 'it held a number, in digits or in words',
  claim: 'it held a claim nobody has confirmed (certificate, delivery time, speed, partner, price, guarantee, tolerance, standard, approval, age, staff or rank)',
  brand: 'it did not name Microns Hub',
  markup: 'it held formatting signs',
} as const;
export type ListingProblem = keyof typeof LISTING_PROBLEMS;

const LINK = /https?:|www\.|@|\b[\p{L}\d-]+\.(?:eu|com|net|org|gr|de|fr|se|nl|online)\b/iu;
const words = (list: string, flags = 'giu') => new RegExp(`(?<![\\p{L}])(?:${list})(?![\\p{L}])`, flags);
/** Words of claims nobody has confirmed, in the languages of the list (en, de, fr, nl, sv). Whole words. */
const CLAIMS: readonly RegExp[] = [
  // age; the Swedish "sedan" alone is "then" ("skicka ritningen och begär sedan en offert")
  words("founded|established|since|decades?|years|gegründet|seit|jahrzehnt\\p{L}*|jahren?|fondée?|depuis|décennies?|années|ans|opgericht|sinds|decennia|jaren|jaar|grundat|grundades|alltsedan|sedan\\s+(?:dess|starten|början|länge|många|flera|generationer|(?:företaget|bolaget|vi)\\s+(?:startade|grundades|bildades))|länge\\s+sedan|årtionden|år"),
  // staff
  words("employees|staff|workforce|people|mitarbeiter\\p{L}*|beschäftigte\\p{L}*|belegschaft|personal|fachkräfte\\p{L}*|salariés|employés|collaborateurs|personnel|medewerkers|werknemers|personeel|anställda|medarbetare"),
  // rank
  words("leading|leader|best|number one|führende\\p{L}*|marktführer|beste[nrs]?|premier|meilleure?s?|toonaangevende?|ledande|marknadsledande|bästa"),
  // speed
  words("days?|hours?|weeks?|fast|fastest|quick|quickly|express|tagen?|stunden|wochen|schnell\\p{L}*|jours?|heures?|semaines?|rapides?|rapidement|délais courts|dagen|uur|uren|weken|snel|snelle|dagar|timmar|veckor|snabb\\p{L}*"),
  // price
  words("cheap|affordable|competitive|low(?:est)? prices?|\\p{L}*günstig\\p{L}*|preiswert\\p{L}*|abordables?|compétitifs?|bas prix|goedkoop|goedkope|voordelige?|lage prijzen|scherpe prijzen|billig\\p{L}*|låga priser|konkurrenskraftig\\p{L}*"),
  // tolerances and precision as a size
  words("tol[eé]ran\\p{L}*|\\p{L}*tol[eé]ranz\\p{L}*|hundredths?|thousandths?|micromet(?:er|re)s?|hundertstel\\p{L}*|tausendstel\\p{L}*|mikrometer\\p{L}*|centièmes?|millièmes?|micromètres?|honderdsten?|duizendsten?|hundradels?|tusendels?|microns(?!\\s+hub)"),
  // standards, approvals and quality systems (F-19: no certificate, stated or implied)
  words("standards|(?:quality|industry|international) standard|standarder|standaarden|norm(?:en|er|es?|gerecht\\p{L}*)?|approved|approvals?|\\p{L}*a[ck]{2}r[eé]dit\\p{L}*|audit\\p{L}*|qualified|qualifi(?:é|ziert)\\p{L}*|gekwalificeerd\\p{L}*|kvalificerad\\p{L}*|quality (?:management|assurance|control|system|policy)|qualitäts\\p{L}+|kwaliteits\\p{L}+|kvalitets\\p{L}+|(?:gestion|management|assurance|contrôle|démarche|système) (?:de )?(?:la )?qualité|zugelassen\\p{L}*|zulassung\\p{L}*|geprüft\\p{L}*|agréée?s?|agréments?|homologu\\p{L}*|goedgekeurde?|goedkeuring\\p{L}*|gekeurde?|erkende?|godkän[dt]\\p{L}*|godkännande\\p{L}*"),
  // Capitals only: "din" is "your" in Swedish.
  words('ISO|DIN|CE|TÜV|ANSI|ASTM|IATF|RoHS|REACH', 'gu'),
];
/** Numbers in words, by language: the Dutch "onze" (our) is eleven in French. Not one, which is the article in most. */
const NUMBER_WORDS: Partial<Record<Lang, RegExp>> = {
  en: words('two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\p{L}+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|dozens?|hundreds?|thousands?|millions?'),
  de: words('zwei|drei|vier|fünf\\p{L}*|sechs|sieben|acht|neun|zehn|elf|zwölf|\\p{L}+zehn|\\p{L}*(?:zwanzig|dreißig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig|hundert|tausend)\\p{L}*|dutzend\\p{L}*|million\\p{L}*'),
  fr: words('deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|(?:dizaine|douzaine|quinzaine|vingtaine|trentaine|quarantaine|cinquantaine|centaine)s?|cents?|mille|milliers?|millions?'),
  nl: words('twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf|\\p{L}+tien|\\p{L}*(?:twintig|dertig|veertig|vijftig|zestig|zeventig|tachtig|negentig|honderd|duizend)\\p{L}*|tientallen|dozijn\\p{L}*|miljoen\\p{L}*'),
  sv: words('två|tre|fyra|fem|sex|sju|åtta|nio|tio|elva|tolv|tretton|fjorton|femton|sexton|sjutton|arton|nitton|\\p{L}*(?:tjugo|trettio|fyrtio|femtio|sextio|sjuttio|åttio|nittio|hundra|tusen)\\p{L}*|tiotals?|dussin\\p{L}*|miljon\\p{L}*'),
};

const found = (text: string, patterns: readonly RegExp[]): string[] => patterns.flatMap((re) => text.match(re) ?? []);
const numbersIn = (text: string, language: Lang): string[] => {
  const re = NUMBER_WORDS[language];
  return [...(text.replace(/(?<![\p{L}\p{N}])3D(?![\p{L}\p{N}])/giu, '').match(/\p{N}+/gu) ?? []), ...(re ? found(text, [re]) : [])];
};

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

export function listingProblems(text: string, length: { min: number; max: number }, language: Lang): ListingProblem[] {
  const out: ListingProblem[] = [];
  if (text.length < length.min || text.length > length.max) out.push('length');
  if (LINK.test(text)) out.push('link');
  if (numbersIn(text, language).length > 0) out.push('number');
  if (found(text, CLAIMS).length > 0 || text.split('\n').flatMap(splitSentences).some((s) => hasUnconfirmedClaim(s))) out.push('claim');
  if (!text.includes('Microns Hub')) out.push('brand');
  if (/[*#<>_`|]|^\s*[-•]/mu.test(text)) out.push('markup');
  return out;
}

/** What the second attempt is told: each problem in words, with what was found where a word list refused it. */
export function refusalReasons(text: string, problems: readonly ListingProblem[], language: Lang): string[] {
  const hits: Partial<Record<ListingProblem, string[]>> = { number: numbersIn(text, language), claim: found(text, CLAIMS) };
  return problems.map((p) => {
    const list = [...new Set((hits[p] ?? []).map((w) => w.toLowerCase()))].slice(0, 10);
    return LISTING_PROBLEMS[p] + (list.length > 0 ? `: ${list.join(', ')}` : '');
  });
}
