// What the answer of the fact check means (roadmap WP 7.1). The model names statements and where each is proven; this
// code decides. Pure except for the hash.
//
//   readAnswer(segment, statements, sources)   the points of one paragraph that a person has to look at
//   viewOf(article, review)                    the whole text with its open points
//
// Rules
//   - A statement is proven when it stands word for word in the paragraph, its source was handed over, the quote stands
//     word for word in ONE line of that source, and every number, unit, standard and grade of the statement is in that line.
//   - Every number and standard code finds itself must lie in a proven statement; else it is a point, also when the model
//     did not mention it. A claim about Microns Hub needs a confirmed fact; a price is never proven.
//   - A certificate is never proven, whoever is said to hold it: the only fact about certificates is that there are none.
//     A sentence with such a claim or another promise is a point also when its numbers and standards are proven.
//   - An answer that cannot be matched to the paragraph proves nothing: the paragraph stays 'not checked'.
//   - A paragraph without a stored result is one open point. There is no state that means "fine" without a result.

import type { PointKind, ReviewPoint, ReviewState, ReviewView } from '../../../shared/src/business/article-review';
import { hasContentClaim } from '../../../../middleware/labels/contentPageLabels';
import { splitSentences } from '../../../../middleware/labels/claimFilter';
import { sha256hex } from '../agents/ids';
import { checkables, gradesOf, oneLine, sameNumber, segmentsOf, standardOf, unitsOf, type ArticleTexts, type Found, type Segment } from './segments';
import { topicWords } from '../content/generate-prompt';
import { namedMaterials, type Source } from './sources';

export interface Statement {
  text: string;
  kind: 'number' | 'standard' | 'claim';
  source: string;
  quote: string;
}

export interface StoredPoint { id: string; kind: PointKind; text: string }
export interface SegmentResult {
  points: StoredPoint[];
  proven: Array<{ text: string; source: string }>;
}

const plain = (s: string): string => oneLine(s).replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
const COMPANY = /\bMicrons\s?Hub\b|\b(?:[Ww]e|WE|[Oo]urs?|OUR|us)\b/;
/** The facts file names certificates only to say that there are none, so a quote of it proves no such claim. */
const CERTIFICATE = /certif|complian|accredit|approved|qualified|\b(?:ISO|AS|IATF|EN|NADCAP|ITAR)\b/i;
/** Somebody or something is certified, approved or works to a quality system. */
const CERTIFIED = /certif|accredit|\b(?:ISO\s?(?:9001|13485|14001|45001)|(?:AS|EN)\s?9100|IATF|NADCAP|ITAR)\b|\b(?:ISO|AS|EN|DIN|ASTM|AMS|MIL)\b.*\b(?:compl(?:y|ies|iant|iance)|approv\w+|qualified|registered)\b|\b(?:compl(?:y|ies|iant|iance)|approv\w+|qualified|registered)\b.*\b(?:ISO|AS|EN|DIN|ASTM|AMS|MIL)\b/i;
/** The fact that says there are no certificates; it repeats the words of the claims it forbids. */
const NO_CERTIFICATES = 'F-19';
const MONEY = /[€$£]|\b(?:EUR|USD|GBP|euros?|dollars?)\b/i;

export const pointId = async (key: string, kind: PointKind, text: string): Promise<string> => (await sha256hex(`${key}\n${kind}\n${text}`)).slice(0, 20);

/** The line of a source that proves a statement, or null. */
export function proofOf(s: Statement, sources: readonly Source[]): Source | null {
  const quote = plain(s.quote);
  const source = sources.find((x) => x.id === s.source);
  if (!source || source.id === NO_CERTIFICATES || quote.length < 6 || MONEY.test(s.text) || CERTIFIED.test(s.text)) return null;
  if (COMPANY.test(s.text) && (!source.id.startsWith('F-') || CERTIFICATE.test(s.text))) return null;
  const line = source.lines.map(plain).find((l) => l.includes(quote));
  if (line === undefined) return null;
  // The value of one grade proves nothing about another.
  if (source.id.startsWith('material:')) {
    const inLine = namedMaterials(line);
    if (namedMaterials(s.text).some((m) => `material:${m.slug}` !== source.id && !inLine.includes(m))) return null;
  }
  const names = [line, ...source.lines.filter((l) => l.includes(', designation: '))].flatMap((l) => l.match(/\d+(?:\.\d+)*/g) ?? []);
  if (gradesOf(s.text).some((g) => !names.includes(g))) return null;
  const there = checkables(line);
  if (checkables(s.text).length === 0) {
    const said = topicWords(line);
    if ([...topicWords(s.text)].filter((w) => said.has(w)).length < 2) return null;
  }
  // A designation in the line ("6061") counts as well: checkables() leaves those out.
  const numbers = [...there.filter((f) => f.kind === 'number').map((f) => f.text), ...(line.match(/\d+(?:[.,]\d+)*/g) ?? [])];
  const standards = there.filter((f) => f.kind === 'standard').map((f) => standardOf(f.text));
  for (const f of checkables(s.text)) {
    // "IT6" is proven by "IT6", not by any 6.
    if (f.lead && !there.some((x) => x.lead?.trim() === f.lead!.trim() && sameNumber(x.text, f.text))) return null;
    if (f.kind === 'number' ? !numbers.some((n) => sameNumber(n, f.text)) : !standards.some((x) => { const want = standardOf(f.text); return x.id === want.id && (want.year === null || x.year === want.year); })) return null;
  }
  const units = unitsOf(line);
  for (const u of unitsOf(s.text)) if (!units.has(u)) return null;
  return source;
}

/** Every place of `needle` in `text`. */
function placesOf(text: string, needle: string): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  for (let i = text.indexOf(needle); i >= 0 && needle; i = text.indexOf(needle, i + needle.length)) out.push([i, i + needle.length]);
  return out;
}

/** The number with the word or unit behind it, so that a mark says what it is about. */
function shown(text: string, f: Found): string {
  if (f.kind === 'standard') return f.text;
  const after = /^\s?(?:[%°µμ€$²³/·a-z]+)/iu.exec(text.slice(f.at + f.text.length));
  const lead = f.lead ?? '';
  const before = /[±≤≥<>~€$£+–-]\s?$/u.exec(text.slice(0, f.at - lead.length));
  return `${before?.[0] ?? ''}${lead}${f.text}${after?.[0] ?? ''}`;
}

/** null: the answer does not fit the paragraph, which stays unchecked. */
export async function readAnswer(seg: Pick<Segment, 'key' | 'text'>, statements: readonly Statement[], sources: readonly Source[]): Promise<SegmentResult | null> {
  const text = plain(seg.text);
  const proven: SegmentResult['proven'] = [];
  const open: Array<{ kind: PointKind; text: string; places: Array<readonly [number, number]> }> = [];
  const covered: Array<readonly [number, number]> = [];
  for (const s of statements) {
    const words = plain(s.text);
    const places = placesOf(text, words);
    if (places.length === 0) return null;
    // "310 MPa" alone says nothing that could be compared; a row of a table does.
    const whole = words === text || (words.match(/\p{L}{2,}/gu) ?? []).length >= 3;
    const source = whole ? proofOf({ ...s, text: words }, sources) : null;
    if (source) {
      covered.push(...places);
      proven.push({ text: words, source: source.name });
    } else open.push({ kind: s.kind, text: words, places });
  }
  const within = (list: ReadonlyArray<readonly [number, number]>, from: number, to: number): boolean => list.some(([a, b]) => from >= a && to <= b);
  // A statement that lies in a proven one is proven with it.
  const points = open.filter((o) => o.places.some(([a, b]) => !within(covered, a, b)));
  for (const f of checkables(text)) {
    const [from, to] = [f.at, f.at + f.text.length];
    if (within(covered, from, to) || within(points.flatMap((p) => p.places), from, to)) continue;
    const words = shown(text, f);
    points.push({ kind: f.kind, text: words, places: placesOf(text, words) });
  }
  let at = 0;
  for (const sentence of splitSentences(text)) {
    const from = text.indexOf(sentence, at);
    if (from < 0) continue;
    at = from + sentence.length;
    const certified = CERTIFIED.exec(sentence);
    if (certified) {
      // Only a mark that shows this claim makes a second one superfluous.
      const [a, b] = [from + certified.index, from + certified.index + certified[0].length];
      if (!points.some((p) => p.places.some(([x, y]) => (x <= from && y >= at - 1) || (p.kind === 'claim' && x <= a && y >= b)))) points.push({ kind: 'claim', text: sentence, places: [[from, at]] });
      continue;
    }
    // Numbers have their own marks above: only what is said about the company or promised is added here.
    if (!COMPANY.test(sentence) && !hasContentClaim(checkables(sentence).length === 0 ? sentence : sentence.replace(/\d+/g, ''))) continue;
    const touched = (list: ReadonlyArray<readonly [number, number]>): boolean => list.some(([a, b]) => a < at && b > from);
    if (touched(points.filter((p) => p.kind === 'claim').flatMap((p) => p.places))) continue;
    const companyProven = proven.some((p) => COMPANY.test(p.text) && sentence.includes(p.text));
    if (!companyProven) points.push({ kind: 'claim', text: sentence, places: [[from, at]] });
  }
  const out: StoredPoint[] = [];
  for (const p of points) {
    const id = await pointId(seg.key, p.kind, p.text);
    if (!out.some((x) => x.id === id)) out.push({ id, kind: p.kind, text: p.text });
  }
  return { points: out, proven };
}

// ----- the text with its open points -----

export interface ReviewRow extends Record<string, unknown> {
  article_id: string;
  state: ReviewState;
  checks: Record<string, SegmentResult>;
  confirmed: Array<{ id: string; by: string; at: string }>;
  error: string | null;
  /** The check that may write; an older one stops. */
  request_id: string | null;
  released_at: string | null;
  created_at: string;
  updated_at: string;
}

const isResult = (v: unknown): v is SegmentResult => typeof v === 'object' && v !== null && Array.isArray((v as SegmentResult).points) && Array.isArray((v as SegmentResult).proven);

/** The stored result of a paragraph; undefined when it has none that can be read. */
export const resultOf = (review: Pick<ReviewRow, 'checks'>, key: string): SegmentResult | undefined => {
  const v = Object.prototype.hasOwnProperty.call(review.checks ?? {}, key) ? review.checks[key] : undefined;
  return isResult(v) ? v : undefined;
};

export async function viewOf(article: ArticleTexts & { id: string }, review: ReviewRow): Promise<ReviewView> {
  const confirmed = new Set((Array.isArray(review.confirmed) ? review.confirmed : []).map((c) => c.id));
  const view: ReviewView = { article_id: article.id, title: article.title, state: review.state, error: review.error, open: 0, segments: [] };
  const open = new Set<string>();
  for (const s of await segmentsOf(article)) {
    const result = resultOf(review, s.key);
    const stored = result?.points ?? [{ id: await pointId(s.key, 'not_checked', s.text), kind: 'not_checked' as const, text: s.text }];
    const points: ReviewPoint[] = stored.map((p) => ({ ...p, confirmed: confirmed.has(p.id) }));
    for (const p of points) if (!p.confirmed) open.add(p.id);
    view.segments.push({ field: s.field, heading: s.heading, text: s.text, points, proven: result?.proven ?? [] });
  }
  view.open = open.size;
  return view;
}
