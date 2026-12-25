// The texts of one story (roadmap WP 7.3): what the model is given, the checks its answer must pass, and the finished
// texts of the cards. Pure.
//
// Rules
//   - The model sees the title and the text of one published article, in one delimited data block. Sentences the claim
//     filter of the website would hide are taken out before.
//   - Every text of the answer passes textProblem() sentence by sentence, or the piece is not used: no unconfirmed claim,
//     certificate, price, customer, photo, "we", link, address or markup; every number, number word and code such as M6
//     stands in the text the model was given, and a number with a unit stands there with that unit.
//   - The checks know words, not meaning: they cannot see whether a sentence says what the article says. The card is read
//     by a person before anything goes out.
//   - Code writes everything else: links, hashtag line, timing of the script, numbers of the slides.

import { hasUnconfirmedClaim, splitSentences, TIME_UNIT_RE } from '../../../../middleware/labels/claimFilter';
import { normalise, numbersOf } from '../chat/output-filter';
import { numberWordsOf } from '../chat/number-words';
import { htmlToText } from '../mail-in/parse';
import { FORMATS, type Format } from './formats';

/** Characters of an article the model is given. */
export const ARTICLE_MAX = 12_000;
/** Below this an article has nothing to draw a post from. */
export const ARTICLE_MIN = 600;
export const VIDEO_SECONDS = 20;
/** Words that can be spoken in that time (about 165 a minute). */
export const SPOKEN_WORDS_MAX = 55;

export interface Source {
  title: string;
  text: string;
}

export interface Story {
  linkedin: { text: string; hashtags: string[] } | null;
  video: { title: string; lines: Array<{ say: string; on_screen: string }>; caption: string; hashtags: string[] } | null;
  carousel: { slides: Array<{ title: string; text: string }>; caption: string; hashtags: string[] } | null;
}
export type Piece = keyof Story;
export const PIECES: readonly Piece[] = ['linkedin', 'video', 'carousel'];

/** The article as plain text without the sentences the website itself hides. */
export function sourceOf(title: string, html: string): Source {
  const lines = htmlToText(html).split('\n').map((line) => (hasUnconfirmedClaim(line) ? splitSentences(line).filter((s) => !hasUnconfirmedClaim(s)).join(' ') : line).trim());
  const text = lines.filter(Boolean).join('\n');
  // Cut between words, so that no number is cut in two.
  return { title: title.trim(), text: text.length <= ARTICLE_MAX ? text : text.slice(0, ARTICLE_MAX).replace(/\s\S*$/, '') };
}

/** The user turn; `problems` are codes of this module, never a text of the model. */
export function storyInput(source: Source, format: Format, problems: readonly string[] = []): string {
  const data = JSON.stringify({ title: source.title, text: source.text }).replace(/</g, '\\u003c');
  const again = problems.length ? `\n\nA first answer was refused by the checks: ${problems.join(', ')}. Write all three pieces again without these problems.` : '';
  return `<article>\n${data}\n</article>\n\nFormat: ${format}${again}`;
}

const words = (list: string): RegExp => new RegExp(`(?<![\\p{L}\\d])(?:${list.trim().split(/\s*,\s*/).map((w) => (w.endsWith('*') ? `${w.slice(0, -1)}\\p{L}*` : w).replace(/ /g, '[\\s-]+')).join('|')})(?![\\p{L}\\d])`, 'iu');

const FIRST_PERSON = words("we, we'*, our, ours, us, my, mine, me, microns*");
const PEOPLE = words('customer*, client*, case study, case studies, testimonial*, review*, trusted by, success story');
const PICTURE = words('photo*, picture*, image*, pictured');
const STORY = words('last week, last month, last year, yesterday, recently, true story, real story, real case, once saw, years of experience');
const CERTIFICATE = words('rohs, nadcap, itar, atex, ce mark*, ce label*, accredit*, complian*, inspection report*, approved by, tested to, qualified to, conform*');
const REACH = /(?<![\p{L}])REACH(?![\p{L}])/u;
const PRICE = words('eur, euro, euros, usd, dollar*, gbp, discount*, free quote, for free, free of charge, cheap*, best price*, lowest price*, instant quote*');
const AMOUNT = words('half, halves, double*, twice, triple*, dozen*, hundreds, thousands, millions, majority, percent');
const LINK = /@|:\/\/|www\.|(?<![\p{L}\d])[a-z0-9-]{2,63}\.(?:com|net|org|info|io|eu|de|uk|gr|me|co|ly|link)(?![\p{L}\d])/iu;

const UNIT = '(?:mm²|mm2|cm²|cm2|m²|m2|mm|cm|µm|μm|um|nm|km|m|inches|inch|ft|kg|mg|g|kN|N|MPa|GPa|bar|psi|°C|°F|°|degrees|%|percent|rpm|kW|W|V|A|HRC|HV|HB)';
const NUM = '\\d+(?:[.,]\\d+)*';
// Runs on whole articles, so every text has one way to match: single spaces only (measuresOf), and a comma separates two
// numbers only before a space or after a unit; between two digits it belongs to the number. Otherwise a long list of
// numbers takes exponential time.
const MEASURE = new RegExp(`(?<![\\p{L}\\d.,])(${NUM}(?: ?(?:${UNIT} ?)?(?:-|–|—|to|and|or|x|×|/|±|,(?= )|(?<!\\d),) ?${NUM})*)[ -]*(${UNIT})(?![\\p{L}\\d²])`, 'gu');
const canonicalUnit = (u: string): string => ({ 'μm': 'µm', um: 'µm', inches: 'inch', percent: '%', degrees: '°', mm2: 'mm²', cm2: 'cm²', m2: 'm²' })[u] ?? u;

/** 'number unit' of every measure of a text; in "1 to 3 mm" both numbers have the unit. */
function measuresOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.replace(/\s+/g, ' ').matchAll(MEASURE)) for (const n of numbersOf(m[1].replace(/[^\d.,]+/g, ' '))) out.add(`${n} ${canonicalUnit(m[2])}`);
  return out;
}

/** Whole numbers that stand alone (a cell of a table, the end of a line): their unit is in a heading. */
function bareNumbersOf(text: string): Set<string> {
  return new Set([...text.matchAll(new RegExp(`(?<![\\p{L}\\d.,])(${NUM})(?![.,]?\\d)(?=[ \\t]*(?:$|[\\n;:)(|\\d]))`, 'gmu'))].flatMap((m) => [...numbersOf(m[1])]));
}

const MEASURE_WORD = new RegExp(`^${NUM}${UNIT}$`, 'iu');
/** M6, H7, Ra3.2, 316L, the parts of Ti-6Al-4V: letters and digits in one word, but not "1.5mm". */
const codesOf = (text: string): string[] => (text.match(/[\p{L}\d]+(?:[.,]\d[\p{L}\d]*)*/gu) ?? [])
  .filter((c) => /\p{L}\d|\d\p{L}/u.test(c) && !MEASURE_WORD.test(c))
  .map((c) => c.toLowerCase());
/** The codes a text may repeat: its own, and the part before a further letter (M6 of M6x20, S235 of S235JR). */
const knownCodesOf = (text: string): Set<string> => new Set(codesOf(text).flatMap((c) => [c, ...(c.match(/^\p{L}+\d+(?:[.,]\d+)*(?=\p{L})/u) ?? [])]));

export interface Facts {
  numbers: Set<string>;
  words: Set<string>;
  measures: Set<string>;
  bare: Set<string>;
  codes: Set<string>;
  text: string;
}

export function factsOf(source: Source): Facts {
  const raw = `${source.title}\n${source.text}`.normalize('NFKC');
  return { numbers: numbersOf(raw), words: numberWordsOf(normalise(raw)), measures: measuresOf(raw), bare: bareNumbersOf(raw), codes: knownCodesOf(raw), text: raw.toLowerCase().replace(/\s+/g, ' ') };
}

function sentenceProblem(s: string, f: Facts): string | null {
  if (hasUnconfirmedClaim(s)) return 'claim';
  if (CERTIFICATE.test(s) || REACH.test(s)) return 'certificate';
  if (/[€$£]/.test(s) || PRICE.test(s)) return 'price';
  if (PEOPLE.test(s) || STORY.test(s)) return 'customer_or_story';
  if (PICTURE.test(s)) return 'photo';
  if (FIRST_PERSON.test(s) || /(?<![\p{L}.])I(?![\p{L}.])/u.test(s)) return 'first_person';
  const inWords = [...numberWordsOf(s)].filter((n) => n !== '1');
  if (inWords.length > 0 && TIME_UNIT_RE.test(s)) return 'claim';
  for (const n of numbersOf(s)) if (!f.numbers.has(n)) return 'number';
  if (inWords.some((n) => !f.numbers.has(n) && !f.words.has(n))) return 'number';
  const amount = AMOUNT.exec(s);
  if (amount && !f.text.includes(amount[0].toLowerCase())) return 'number';
  if (codesOf(s).some((c) => !f.codes.has(c))) return 'number';
  for (const m of measuresOf(s)) if (!f.measures.has(m) && !f.bare.has(m.split(' ')[0])) return 'number_unit';
  return null;
}

/** The first problem of a text of the model, as a code, or null. */
export function textProblem(raw: string, f: Facts): string | null {
  if (/[\p{Cf}\p{Cc}]/u.test(raw.replace(/\n/g, ' ')) || /[<>{}[\]|*_`~#\\]/.test(raw) || /\p{Extended_Pictographic}/u.test(raw)) return 'markup';
  if (/(?![\p{Script=Latin}\p{Script=Greek}])\p{L}|\p{Script=Greek}{2}|(?![0-9])\p{Nd}/u.test(raw.normalize('NFKC').replace(/[ªº]/g, ''))) return 'script';
  if (LINK.test(raw)) return 'link';
  for (const line of raw.split('\n')) {
    for (const sentence of splitSentences(line)) {
      const problem = sentenceProblem(normalise(sentence), f);
      if (problem) return problem;
    }
  }
  return null;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim() : '');
const line = (v: unknown): string => text(v).replace(/\s*\n\s*/g, ' ');
const field = (o: unknown, k: string): unknown => (o !== null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const between = (s: string, min: number, max: number): boolean => s.length >= min && s.length <= max;

/** At most five hashtags; one that is not a plain word, or that the checks refuse, is left out. */
function hashtagsOf(v: unknown, f: Facts): string[] {
  const out: string[] = [];
  for (const raw of list(v)) {
    const tag = line(raw).replace(/^#/, '');
    if (!/^[A-Za-z][A-Za-z0-9]{1,29}$/.test(tag) || out.some((t) => t.toLowerCase() === tag.toLowerCase())) continue;
    const spoken = tag.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
    if ([tag, spoken].some((t) => sentenceProblem(t, f) !== null)) continue;
    out.push(tag);
  }
  return out.slice(0, 5);
}

const wordsIn = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** The pieces of an answer that passed, and why the others did not. */
export function checkedStory(value: unknown, f: Facts): { story: Story; problems: Partial<Record<Piece, string>> } {
  const story: Story = { linkedin: null, video: null, carousel: null };
  const problems: Partial<Record<Piece, string>> = {};
  const firstProblem = (texts: readonly string[]): string | null => texts.map((t) => textProblem(t, f)).find((p) => p !== null) ?? null;

  const li = { text: text(field(field(value, 'linkedin'), 'text')), hashtags: hashtagsOf(field(field(value, 'linkedin'), 'hashtags'), f) };
  const liProblem = between(li.text, 150, 1500) ? firstProblem([li.text]) : 'length';
  if (liProblem) problems.linkedin = liProblem;
  else story.linkedin = li;

  const v = field(value, 'video');
  const video = { title: line(field(v, 'title')), lines: list(field(v, 'lines')).map((l) => ({ say: line(field(l, 'say')), on_screen: line(field(l, 'on_screen')) })), caption: text(field(v, 'caption')), hashtags: hashtagsOf(field(v, 'hashtags'), f) };
  const spoken = video.lines.reduce((n, l) => n + wordsIn(l.say), 0);
  const videoFits = between(video.title, 5, 90) && between(video.caption, 20, 500) && video.lines.length >= 3 && video.lines.length <= 7
    && video.lines.every((l) => between(l.say, 2, 200) && between(l.on_screen, 1, 80)) && spoken <= SPOKEN_WORDS_MAX;
  const videoProblem = videoFits ? firstProblem([video.title, video.caption, ...video.lines.flatMap((l) => [l.say, l.on_screen])]) : 'length';
  if (videoProblem) problems.video = videoProblem;
  else story.video = video;

  const c = field(value, 'carousel');
  const carousel = { slides: list(field(c, 'slides')).map((s) => ({ title: line(field(s, 'title')), text: text(field(s, 'text')) })), caption: text(field(c, 'caption')), hashtags: hashtagsOf(field(c, 'hashtags'), f) };
  const carouselFits = carousel.slides.length >= 3 && carousel.slides.length <= 8 && between(carousel.caption, 20, 900) && carousel.slides.every((s) => between(s.title, 2, 80) && s.text.length <= 260);
  const carouselProblem = carouselFits ? firstProblem([carousel.caption, ...carousel.slides.flatMap((s) => [s.title, s.text])]) : 'length';
  if (carouselProblem) problems.carousel = carouselProblem;
  else story.carousel = carousel;
  return { story, problems };
}

// ----- The texts of the cards -----

const tagLine = (tags: readonly string[]): string => tags.map((t) => `#${t}`).join(' ');
const blocks = (...parts: Array<string | false>): string => parts.filter(Boolean).join('\n\n');

/** The exact post on LinkedIn or Facebook. */
export function postBody(p: NonNullable<Story['linkedin']>, link: string): string {
  return blocks(p.text, `Read the article: ${link}`, tagLine(p.hashtags));
}

export function videoBody(v: NonNullable<Story['video']>, format: Format, links: { tiktok: string; youtube: string }): string {
  const total = v.lines.reduce((n, l) => n + wordsIn(l.say), 0);
  let said = 0;
  const at = (n: number): number => Math.round((n / total) * VIDEO_SECONDS);
  const script = v.lines.map((l) => {
    const from = at(said);
    said += wordsIn(l.say);
    return `${from}-${at(said)} s\nSay: ${l.say}\nOn screen: ${l.on_screen}`;
  });
  return blocks(
    `SCRIPT (${FORMATS[format]}, ${VIDEO_SECONDS} seconds, upright video)`,
    ...script,
    `TIKTOK, CAPTION\n${v.caption}`,
    tagLine(v.hashtags),
    `Link for the profile: ${links.tiktok}`,
    `YOUTUBE SHORTS, TITLE\n${v.title}`,
    `YOUTUBE SHORTS, DESCRIPTION\n${v.caption}`,
    `Read the article: ${links.youtube}`,
    tagLine(v.hashtags),
  );
}

export function carouselBody(c: NonNullable<Story['carousel']>, format: Format, link: string): string {
  return blocks(
    `CAROUSEL (${FORMATS[format]}, ${c.slides.length} slides)`,
    ...c.slides.map((s, i) => `Slide ${i + 1}\n${[s.title, s.text].filter(Boolean).join('\n')}`),
    `CAPTION\n${c.caption}`,
    tagLine(c.hashtags),
    `Link for the profile: ${link}`,
  );
}
