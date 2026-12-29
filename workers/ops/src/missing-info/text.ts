// The text of the questions (roadmap WP 4.3). Code writes greeting, frame and list; the model may only word one question
// per given point. Without a usable answer the fixed sentences of customer-messages.js are used, in the same 14 languages.
//
// Rules
//   - The model sees the language, the point codes and the part names, in one delimited data block; no address, no
//     contact, no company, no mail text.
//   - Its answer counts only as a whole: exactly the given points, each once, one line, no link, address, markup or
//     price, and no number that was not in the data (so no invented size, date or limit).
//   - Part names are the customer's text: one line, 60 characters, and left out ("#2") when they look like a link or
//     address, or are the name the system gave ("Part 2", "Part 2 RFQ-<date>-<n>-2").
//   - Files that never arrived are named the same way: cleaned, cut, left out when they look like a link. The model does not
//     see them; their question is always the fixed one.
//   - Names come from a public form without a length limit per field: they are cut before any pattern is tried on them.

import { MISSING_CODES, type MissingCode, type MissingPoint } from '../../../shared/src/business/missing-info';
import type { PartFacts } from '../../../shared/src/business/request-facts';
import { customerText, greeting, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';

export const QUESTION_MAX = 300;
const NAMES_MAX = 8;
const NAME_MAX = 60;

/** Characters of a name that are looked at. */
const RAW_MAX = 200;

const LINK_LIKE = /@|:\/\/|www\.|\b[a-z0-9-]{1,63}\.(com|net|org|info|biz|io|ru|cn|xyz|top|site|online|shop|link|click|eu|de|uk|me|co)\b/i;

/** The names the intake ('Part 2') and create_public_rfq ('Part 2 RFQ-24122026-1-2') give a part. */
const DEFAULT_NAME = /^(part|teil)?\s?\d*(\s(RFQ|ORD)-[\d-]+)?$/i;

/** One line without control characters, brackets or marks that turn the text around. */
const clean = (name: string): string => name.slice(0, RAW_MAX).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e<>]+/g, ' ').replace(/\s+/g, ' ').trim();

function cut(name: string): string {
  const chars = [...name];
  return chars.length > NAME_MAX ? `${chars.slice(0, NAME_MAX - 1).join('')}…` : name;
}

/** A part as the mail names it. */
export function partLabel(p: Pick<PartFacts, 'no' | 'name'>): string {
  const name = clean(p.name);
  return !name || DEFAULT_NAME.test(name) || LINK_LIKE.test(name) ? `#${p.no}` : cut(name);
}

export interface Point {
  code: MissingCode;
  /** Names of the parts; empty when the request has one part or the point is about the whole request. For 'files' the
   *  names of the files. */
  parts: string[];
}

const some = (names: string[]): string[] => (names.length > NAMES_MAX ? [...names.slice(0, NAMES_MAX), '…'] : names);

export function pointsForText(missing: readonly MissingPoint[], parts: readonly PartFacts[]): Point[] {
  return missing.map((m) => {
    if (m.code === 'files') return { code: m.code, parts: some((m.files ?? []).map(clean).filter((n) => n && !LINK_LIKE.test(n)).map(cut)) };
    return { code: m.code, parts: some(parts.length < 2 ? [] : parts.filter((p) => m.parts.includes(p.no)).map(partLabel)) };
  });
}

/** The user turn of the prompt. */
export function questionsInput(language: CustomerLanguage, points: readonly Point[]): string {
  const data = JSON.stringify({ language, points: points.map((p) => ({ point: p.code, parts: p.parts })) });
  return `<request>\n${data.replace(/</g, '\\u003c')}\n</request>`;
}

/** The questions by point, or null when the answer breaks a rule. */
export function checkedQuestions(value: unknown, points: readonly Point[]): Map<MissingCode, string> | null {
  const list = (value as { questions?: unknown } | null)?.questions;
  if (!Array.isArray(list) || list.length !== points.length) return null;
  const known = new Set(points.flatMap((p) => p.parts).join(' ').match(/\d+/g) ?? []);
  const out = new Map<MissingCode, string>();
  for (const q of list as Array<{ point?: unknown; question?: unknown }>) {
    const code = q?.point as MissingCode;
    const text = typeof q?.question === 'string' ? q.question.trim() : '';
    if (!MISSING_CODES.includes(code) || !points.some((p) => p.code === code) || out.has(code)) return null;
    if (text.length < 8 || text.length > QUESTION_MAX || !text.includes('?')) return null;
    // No name from the data contains one of these, so they are refused anywhere.
    if (/[\u0000-\u001f\u007f<>]/.test(text) || LINK_LIKE.test(text)) return null;
    // Names may contain anything else (bracket_v2, Plate 12.5); the words around them must be plain.
    const rest = points.flatMap((p) => p.parts).filter((n) => n !== '…').sort((a, b) => b.length - a.length).reduce((t, n) => t.split(n).join(' '), text);
    if (/[{}*_`[\]|€$£]/.test(rest) || (rest.match(/\d+/g) ?? []).some((n) => !known.has(n))) return null;
    out.set(code, text);
  }
  return out;
}

function fixedQuestion(lang: CustomerLanguage, p: Point): string {
  return `${customerText(lang, 'missing_info', p.code)}${p.parts.length ? ` (${p.parts.join(', ')})` : ''}`;
}

export function mailBody(o: { language: CustomerLanguage; name: string; number: string; points: readonly Point[]; questions: ReadonlyMap<MissingCode, string> | null }): string {
  const { language: lang, points } = o;
  const given = o.name.slice(0, RAW_MAX);
  const name = LINK_LIKE.test(given) ? '' : given.replace(/[\u0000-\u001f\u007f<>]+/g, ' ').slice(0, 100);
  return [
    greeting(lang, name),
    '',
    customerText(lang, 'missing_info', 'intro', { number: o.number }),
    '',
    ...points.map((p, i) => `${points.length > 1 ? `${i + 1}. ` : ''}${o.questions?.get(p.code) ?? fixedQuestion(lang, p)}`),
    '',
    customerText(lang, 'missing_info', 'outro'),
    '',
    customerText(lang, 'common', 'regards'),
    'Microns Hub',
  ].join('\n');
}

/** "Re: <their subject>" keeps the thread together; a normal mail names the request. */
export function mailSubject(lang: CustomerLanguage, number: string, original: string | null): string {
  const own = String(original ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (original === null || !own) return customerText(lang, 'missing_info', 'subject', { number });
  return (/^(re|aw|sv|vs|odp|antw|r|ref|res)\s*:/i.test(own) ? own : `Re: ${own}`).slice(0, 200);
}
