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
//   - Not a number that needs a proof: "5-axis", "3D", "Step 2", "Table 1", and the designation of a common material
//     (6061, 304, 1.4301) when no unit follows.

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
}

const STANDARD = /(?<![\p{L}\d])(?:(?:DIN|EN|ISO|IEC|IATF|ASTM|ASME|ANSI|SAE|AMS|AISI|AWS|NADCA|VDI|VDE|JIS|BS|AS|MIL|UNI|NF|CEN|UL|TS|TR|STD|DTL|PRF|SPEC)[\s/-]*)+(?:[A-Z]{1,2}[\s-]?)?\d+[A-Z]?(?:[-/.]\d+)*(?::\s?\d{4})?/gu;
const NUMBER = /(?<![\p{L}\d.,])\d+(?:[.,]\d+)*/gu;
const PLAIN = /(?<![\p{L}\d.,])\d(?:\.5)?(?:\s?\+\s?\d)?[\s-]?(?:axis|axes|D)(?!\p{L})|(?<!\p{L})(?:step|table|figure|fig\.|phase|question|option)\s\d{1,2}(?![\d.,]*\d|\s?\p{L}{1,3}(?!\p{L}))/giu;
const UNIT_AFTER = /^\s?(?:%|°|µ|μ|[x×]\s?\d|(?:mm|cm|m|km|um|in|MPa|GPa|N|kN|kg|g|t|kW|W|HB|HV|HRC|HRB|bar|rpm|s|min|h|hours?|days?|weeks?|months?|years?|percent|times|parts?|pieces?|units?|EUR|euros?|USD)(?!\p{L}))/iu;
const GRADES = new Set(['1050', '2024', '3003', '5052', '5083', '5754', '6060', '6061', '6063', '6082', '7050', '7075', '301', '303', '304', '316', '321', '410', '416', '420', '430', '440', '1018', '1045', '4130', '4140', '4340', '8620', '1.0037', '1.0038', '1.0503', '1.0577', '1.4021', '1.4301', '1.4305', '1.4307', '1.4401', '1.4404', '1.4571', '2.0401', '3.1355', '3.2315', '3.3211', '3.3535', '3.3547', '3.4365', '3.7035', '3.7165']);

const overlaps = (spans: ReadonlyArray<readonly [number, number]>, at: number, length: number): boolean => spans.some(([a, b]) => at < b && at + length > a);

export function checkables(text: string): Found[] {
  const standards: Found[] = [...text.matchAll(STANDARD)].map((m) => ({ kind: 'standard' as const, text: m[0].trim(), at: m.index }));
  const taken: Array<readonly [number, number]> = [...standards.map((s) => [s.at, s.at + s.text.length] as const), ...[...text.matchAll(PLAIN)].map((m) => [m.index, m.index + m[0].length] as const)];
  const numbers = [...text.matchAll(NUMBER)]
    .filter((m) => !overlaps(taken, m.index, m[0].length))
    .filter((m) => !(GRADES.has(m[0]) && !UNIT_AFTER.test(text.slice(m.index + m[0].length))))
    .map((m) => ({ kind: 'number' as const, text: m[0], at: m.index }));
  return [...standards, ...numbers].sort((a, b) => a.at - b.at);
}

/** 'EN ISO 286-1:2010' -> body 'ENISO286-1', year '2010'. */
export function standardOf(s: string): { id: string; year: string | null } {
  const m = /^(.*?)(?::\s?(\d{4}))?$/.exec(s.trim())!;
  return { id: m[1].toUpperCase().replace(/[\s/]+/g, ''), year: m[2] ?? null };
}

/** A number without thousands commas read as decimals: '1,50' and '1.5' alike, '7,850' only like itself or 7850. */
export function sameNumber(a: string, b: string): boolean {
  const forms = (n: string): string[] => {
    const dot = n.replace(/,/g, '.').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
    return /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(n) ? [n.replace(/,/g, ''), dot] : [dot];
  };
  const other = new Set(forms(b));
  return forms(a).some((f) => other.has(f));
}

const UNIT = /\d\s?(%|°C|°|µm|μm|(?:mm|cm|m|km|MPa|GPa|kN|N|kg|g|kW|W|HB|HV|HRC|HRB|bar|rpm)(?:[²³23])?(?:\/(?:\([^)]{1,8}\)|[a-zµ]{1,3}[²³23]?))?)(?![\p{L}\d])/gu;

/** The units that follow a number in a text. */
export const unitsOf = (text: string): Set<string> => new Set([...text.matchAll(UNIT)].map((m) => m[1].replace(/μ/g, 'µ').replace(/2$/, '²').replace(/3$/, '³')));
