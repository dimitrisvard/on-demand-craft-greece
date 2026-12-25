// Web addresses without http:// or www. in a short text. Pure.
//
//   DOMAIN            for a note to a production partner: a name with a letter, then a usual ending. The ending is in one
//                     case, so a missing space after a full stop ("edges.It must") is no address. It starts at the first
//                     character of a name only, so its time grows with the length of the text and not faster.
//   hasWebAddress()   for a name or company that we print and mail: stricter, because mail and PDF programs make a link of
//                     such a text. Any case, more endings, and any ending before a "/". The part before the ending has
//                     two characters or more, so "S.A. de C.V.", "S.A.de C.V." and "Sp. z o.o." pass.

const TLDS = 'com net org info biz eu de at ch fr es it nl be lu pl pt se dk fi no hu cz sk si gr cy ro bg hr ie uk io'.split(' ');
export const DOMAIN = new RegExp(`(?<![\\p{L}\\p{N}-])[\\p{N}-]*\\p{L}[\\p{L}\\p{N}-]*\\.(?:${[...TLDS, ...TLDS.map((t) => t.toUpperCase())].join('|')})(?![\\p{L}\\p{N}])`, 'u');

const MORE_TLDS = 'ai app cc click club cn co dev icu link live me mobi online pro ru shop site store support tech top tv us vip website xyz'.split(' ');
const ANY_DOMAIN = new RegExp(`[\\p{L}\\p{N}-]{2}\\.(?:${[...TLDS, ...MORE_TLDS].join('|')})(?![\\p{L}\\p{N}])`, 'iu');
const DOMAIN_WITH_PATH = /[\p{L}\p{N}]\.\p{L}{2,}\//u;

/** The text holds something a mail or PDF program would make a link of. */
export function hasWebAddress(text: string): boolean {
  return /\/\/|www\./i.test(text) || DOMAIN_WITH_PATH.test(text) || ANY_DOMAIN.test(text);
}
