// A draft cut into the pieces the fact check compares, and what code finds in them without a model (roadmap WP 7.1). Pure
// except for the hash.
//
//   segmentsOf(article)   every visible text of the article once: title, description, excerpt, then the body in reading order
//   checkables(text)      the numbers and standards of a text, with their place
//
// Rules
//   - No text of the body is left out: whatever stands between two block tags is a piece, also outside <p>; a table row is
//     one piece and carries the header row as context; the alternative text of a picture is a piece of its own.
//   - key = hash of context and text. The same words keep their result, changed words lose it.
//   - A number written as a word is not found here; the model is asked for it.
//   - A number glued to letters counts and keeps them: Ra0.8, IT6, H7, M8, and both numbers of 10x5.
//   - Not a number that needs a proof: "5-axis", "3D model", "Step 2", "Table 1", and the designation of a common material
//     (6061, 304, 1.4301, S355, PA12, T6) when no unit follows. 2024 is a year unless the words speak of an alloy.

import type { SegmentField } from '../../../shared/src/business/article-review';
import { sha256hex } from '../agents/ids';
import { BRAND_NAME } from '../content/generate-prompt';

export interface ArticleTexts {
  title: string;
  content: string | null;
  excerpt: string | null;
  meta_title: string | null;
  meta_description: string | null;
}

export interface Segment {
  key: string;
  field: SegmentField;
  heading: boolean;
  /** Header row of the table a row belongs to. */
  context: string;
  text: string;
}

const ENTITIES: Readonly<Record<string, string>> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', deg: '°', plusmn: '±', times: '×', micro: 'µ', ndash: '–', mdash: '—', hellip: '…', euro: '€', le: '≤', ge: '≥', sup2: '²', sup3: '³', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', middot: '·', Omega: 'Ω', mu: 'μ', shy: '', zwnj: '', zwj: '' };

function decode(s: string): string {
  return s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z0-9]+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name !== undefined) return ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? all;
    const code = dec !== undefined ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });
}

/** One line, no invisible characters. */
export const oneLine = (s: string): string => s.normalize('NFC').replace(/[\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, '').replace(/[\s\u00a0\u2000-\u200a\u202f]+/g, ' ').trim();

const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'ins', 'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr']);
const TAG = /<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

type Piece = { heading: boolean; context: string; text: string };

function bodyPieces(html: string): Piece[] {
  const clean = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const out: Piece[] = [];
  let text = '';
  let heading = false;
  let row = 0;
  let header: string | null = null;
  const flush = (): void => {
    const line = oneLine(decode(text)).replace(/^(?:\| ?)+|(?: ?\|)+$/g, '').trim();
    text = '';
    if (!line) return;
    out.push({ heading, context: row > 0 && header !== null && header !== line ? header : '', text: line });
    if (row > 0 && header === null) header = line;
  };
  let last = 0;
  for (const m of clean.matchAll(TAG)) {
    text += clean.slice(last, m.index);
    last = m.index + m[0].length;
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    if (name === 'img') {
      const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[3]);
      const words = oneLine(decode(alt?.[1] ?? alt?.[2] ?? ''));
      if (words) out.push({ heading: false, context: '', text: words });
    } else if (INLINE.has(name)) {
      // Inside a sentence: the words on both sides stay as they are written.
    } else if (name === 'table') {
      flush();
      row = 0;
      header = null;
    } else if (name === 'tr') {
      flush();
      row = closing ? 0 : 1;
    } else if (name === 'td' || name === 'th') text += closing ? ' | ' : ' ';
    else if (row > 0 || name === 'br') text += ' ';
    else {
      flush();
      heading = !closing && /^h[1-6]$/.test(name);
    }
  }
  text += clean.slice(last);
  flush();
  return out;
}

const BRAND_SUFFIX = new RegExp(`\\s*[|–-]\\s*${BRAND_NAME}\\s*$`, 'i');

export async function segmentsOf(a: ArticleTexts): Promise<Segment[]> {
  const field = (name: SegmentField, v: string | null): Array<Piece & { field: SegmentField }> => {
    const text = oneLine(v ?? '');
    return text ? [{ field: name, heading: false, context: '', text }] : [];
  };
  const pieces = [
    ...field('title', a.title),
    ...field('meta_title', (a.meta_title ?? '').replace(BRAND_SUFFIX, '')),
    ...field('meta_description', a.meta_description),
    ...field('excerpt', a.excerpt),
    ...bodyPieces(a.content ?? '').map((p) => ({ field: 'content' as const, ...p })),
  ];
  const out: Segment[] = [];
  for (const p of pieces) out.push({ ...p, key: (await sha256hex(`${p.context}\n${p.text}`)).slice(0, 24) });
  return out;
}

// ----- what code finds -----

export interface Found {
  kind: 'number' | 'standard';
  text: string;
  at: number;
  /** What stands before a number and belongs to it, as written: 'Ra', 'IT', 'H', 'M', 'HRC '. */
  lead?: string;
}

const STANDARD = /(?<![\p{L}\d])(?:(?:DIN|EN|ISO|IEC|IATF|ASTM|ASME|ANSI|SAE|AMS|AISI|AWS|NADCA|VDI|VDE|JIS|BS|AS|MIL|UNI|NF|CEN|UL|TS|TR|STD|DTL|PRF|SPEC)[\s/-]*)+(?:[A-Z]{1,2}[\s-]?)?\d+[A-Z]?(?:[-/.]\d+)*(?::\s?\d{4})?/gu;
const NUMBER = /(?<![\p{L}\d.,])\.\d+|(?<!\d|\d[.,])\d+(?:[.,]\d+)*/gu;
const FLAT = '(?:models?|files?|print|scan|drawing|CAD|geometr|shape|contour|profile|view|data|design|surface|laser|milling|machin|simulat|sketch|preview|measur|PDF|STEP|DXF|nest|software)';
/** "5-axis", "3D model" and "Step 2"; a depth or radius of "3D" or "5D" is a number. */
const PLAIN = new RegExp(`(?<![\\p{L}\\d.,])(?:\\d(?:\\.5)?(?:\\s?\\+\\s?\\d)?[\\s-]?(?:axis|axes)(?!\\p{L})|(?:2|2\\.5|3)[\\s-]?D(?=(?:(?:\\s?[/,]\\s?|\\s(?:and|or|to)\\s)[23]D)?[\\s-]${FLAT}))|(?<!\\p{L})(?:step|table|figure|fig\\.|phase|question|option)\\s\\d{1,2}(?![\\d.,]*\\d|\\s?\\p{L}{1,3}(?!\\p{L}))`, 'giu');
const METAL = '(?:Al|Mg|Si|Cu|Zn|Pb|Ti|Cr|Ni|Mo|Mn|Fe|Sn|Te|Nb)';
/** Names with digits in them: S355J2, C45, X5CrNi18-10, PA12, CW614N, A96061, T6, CO2; and the 2 of mm2. */
const NAMED = new RegExp(`(?<![\\p{L}\\d])(?:(?:X?\\d{1,3})?(?=[A-Za-z\\d.]*${METAL})(?:(?:${METAL}|[CNHOVWBPS])\\d*(?:\\.\\d+)?){2,}(?:-\\d+)*|\\d{2,3}Cr\\d|Ti-?6Al-?4V|CO2|N2|O2|H2O?|SF6|S[2-9]\\d{2}(?:J[R02]|[A-Z]{1,2}\\d?)?|E[23]\\d{2}|C[1-6][05][ER]?|PA\\s?(?:6|11|12|46|66|612)(?:[\\s-]?GF\\s?\\d{2})?|T\\d{1,4}|H(?:111|112|116|321|22|24|32|34)|CW\\d{3}[A-Z]|[ACRS]\\d{5})(?![\\p{L}\\d])|(?<!\\p{L})(?:[kcm]?m|in|ft)[23](?![\\p{L}\\d])`, 'gu');
/** Written with a space these belong to the number behind them as well. */
const LEAD = /(?<!\p{L})(?:Ra|Rz|Rq|Rt|Rm|Re|IT|HRC|HRB|HB|HV)\s$/u;
/** 'in' is a unit only where no word of a sentence follows. */
const SYMBOLS = '%|°\\s?[CF]|°|µin|µm|μm|(?:mm|cm|m|km|MPa|GPa|kN|N·?m|N|kg|g|kW|W|HB|HV|HRC|HRB|bar|rpm|psi|ksi|Msi|lbf|lbs?|ft|in(?=\\s?(?:[.,;:)|/²³]|$|(?:thick|wide|long|deep|high|or|to)(?!\\p{L})))|kHz|Hz|kJ|J|kV|ppm|ms|min|h|s|K|t)(?:[²³23])?(?:\\/(?:\\([^)]{1,8}\\)|[a-zµ]{1,3}[²³23]?))?|″|"|(?:[x×]\\s?)?D';
const WORDS: ReadonlyArray<readonly [string, string]> = [
  ['per\\s?cent', '%'], ['degrees? Celsius', '°C'], ['degrees? Fahrenheit', '°F'], ['microns?|micromet(?:er|re)s?', 'µm'], ['millimet(?:er|re)s?', 'mm'], ['centimet(?:er|re)s?', 'cm'], ['inch(?:es)?', 'in'], ['feet|foot', 'ft'],
  ['thou|mils?|thousandths?', 'thou'], ['seconds?|secs?', 's'], ['minutes?|mins?', 'min'], ['hours?|hrs?', 'h'], ['(?:working|business)[\\s-]days?', 'working day'], ['days?', 'day'], ['weeks?', 'week'], ['months?', 'month'], ['years?', 'year'], ['times', 'times'],
];
const ANY_WORD = WORDS.map(([w]) => w).join('|');
const UNIT_AFTER = new RegExp(`^\\s?(?:[x×]\\s?\\d|(?:${SYMBOLS}|${ANY_WORD}|parts?|pieces?|units?|EUR|euros?|USD|customers?|companies|buyers?|orders?|suppliers?|shops?|respondents?|holes?|cycles?)(?![\\p{L}\\d]))`, 'iu');
const GRADES = new Set(['1050', '2024', '3003', '5052', '5083', '5754', '6060', '6061', '6063', '6082', '7050', '7075', '301', '303', '304', '316', '321', '410', '416', '420', '430', '440', '1018', '1045', '4130', '4140', '4340', '8620', '1.0037', '1.0038', '1.0503', '1.0577', '1.4021', '1.4301', '1.4305', '1.4307', '1.4401', '1.4404', '1.4571', '2.0401', '3.1355', '3.2315', '3.3211', '3.3535', '3.3547', '3.4365', '3.7035', '3.7165']);

/** 2024 is a year unless the words around it speak of an alloy. */
function alloy2024(before: string, after: string): boolean {
  if (/(?:(?<!\p{L})(?:AW|AA|A|EN)[\s-]?|(?:alumini?um|alloys?|grades?)\s)$/iu.test(before) && !/(?<!\p{L})a\s$/iu.test(before)) return true;
  const other = /(?<![\d.])(\d{4})(?:-T\d+)?(?:,|\/|\s(?:and|or|vs\.?|versus|to))\s?$/u.exec(before);
  if (other && other[1] !== '2024' && GRADES.has(other[1])) return true;
  return /^-?T\d/u.test(after) || (/^\s(?:alumini?um|alloy)(?!\p{L})/iu.test(after) && !/(?<!\p{L})(?:in|since|until|by|during|from|before|after)\s$/iu.test(before));
}

const overlaps = (spans: ReadonlyArray<readonly [number, number]>, at: number, length: number): boolean => spans.some(([a, b]) => at < b && at + length > a);

function scan(text: string): { found: Found[]; grades: string[] } {
  const standards: Found[] = [...text.matchAll(STANDARD)].map((m) => ({ kind: 'standard' as const, text: m[0].trim(), at: m.index }));
  const taken: Array<readonly [number, number]> = [...standards.map((s) => [s.at, s.at + s.text.length] as const), ...[...text.matchAll(PLAIN), ...text.matchAll(NAMED)].map((m) => [m.index, m.index + m[0].length] as const)];
  const numbers: Found[] = [];
  const grades: string[] = [];
  for (const m of text.matchAll(NUMBER)) {
    if (overlaps(taken, m.index, m[0].length)) continue;
    const [before, after] = [text.slice(0, m.index), text.slice(m.index + m[0].length)];
    if (GRADES.has(m[0]) && !UNIT_AFTER.test(after) && (m[0] !== '2024' || alloy2024(before, after))) {
      grades.push(m[0]);
      continue;
    }
    // "10x5" and "3mm5" are two numbers, not a number with a name.
    const lead = /(?<![\p{L}\d])(?![xX]$)\p{L}+$/u.exec(before)?.[0] ?? LEAD.exec(before)?.[0];
    numbers.push({ kind: 'number', text: m[0], at: m.index, ...(lead ? { lead } : {}) });
  }
  return { found: [...standards, ...numbers].sort((a, b) => a.at - b.at), grades };
}

export const checkables = (text: string): Found[] => scan(text).found;

/** The designations of materials that checkables() leaves out. */
export const gradesOf = (text: string): string[] => scan(text).grades;

/** 'EN ISO 286-1:2010' -> body 'ENISO286-1', year '2010'. */
export function standardOf(s: string): { id: string; year: string | null } {
  const m = /^(.*?)(?::\s?(\d{4}))?$/.exec(s.trim())!;
  return { id: m[1].toUpperCase().replace(/[\s/]+/g, ''), year: m[2] ?? null };
}

/** A number without thousands commas read as decimals: '1,50' and '1.5' alike, '7,850' only like itself or 7850. */
export function sameNumber(a: string, b: string): boolean {
  const forms = (n: string): string[] => {
    const dot = n.replace(/,/g, '.').replace(/^\./, '0.').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
    return /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(n) ? [n.replace(/,/g, ''), dot] : [dot];
  };
  const other = new Set(forms(b));
  return forms(a).some((f) => other.has(f));
}

const UNIT = new RegExp(`\\d[\\s-]?(${SYMBOLS})(?![\\p{L}\\d])`, 'gu');
const UNIT_WORDS = WORDS.map(([w, unit]) => [new RegExp(`\\d[\\s-]?(?:${w})(?!\\p{L})`, 'iu'), unit] as const);

const unitName = (u: string): string => (/D$/.test(u) ? 'D' : /^[″"]$/.test(u) ? 'in' : u.replace(/μ/g, 'µ').replace(/[\s·]/g, '').replace(/2$/, '²').replace(/3$/, '³'));

/** The units that follow a number in a text, in one spelling. */
export function unitsOf(text: string): Set<string> {
  const t = text.replace(PLAIN, ' ');
  return new Set([...[...t.matchAll(UNIT)].map((m) => unitName(m[1])), ...UNIT_WORDS.filter(([re]) => re.test(t)).map(([, unit]) => unit)]);
}
