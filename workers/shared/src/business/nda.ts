// The non-disclosure agreement a visitor accepts before he sends files (roadmap WP 2.5): what the browser may send and
// what the server answers. Pure; used by the quote form, microns-site and microns-ops (src/nda/).
//
// Rules
//   - Name, company and address come from anybody. They are printed in a PDF and in mails, so they are cleaned the same
//     way on both sides: one line, limited length, and only letters, digits and signs that the PDF font can print
//     (Latin, Greek, Cyrillic). Anything else (control characters, markup, a web address, also one without http:// or
//     www.) is refused, never repaired.
//   - id is chosen by the browser (a random UUID) for one acceptance, so sending it twice is one acceptance.
//   - text_version is the id of the row in nda_texts that the visitor saw ('<text_id>.<language>'). A text whose text_id is
//     not in the form NDA_TEXT_ID_RE is never shown, and quote.nda cannot be switched on with it (flags/registry.ts).

import { hasWebAddress } from './web-address';

/** Route of microns-site; the same path for reading the text (GET ?lang=) and accepting it (POST). */
export const NDA_PATH = '/api/nda';
export const NDA_LIMITS = Object.freeze({ name: 80, company: 120, email: 254, body: 8_192 });

/** What GET answers: the current approved text in the asked language, else in English. */
export interface NdaText {
  v: 1;
  text_version: string;
  language: string;
  title: string;
  /** Paragraphs separated by an empty line; one that starts with '# ' is a heading. No markup. */
  body: string;
  /** The sentence beside the box. */
  accept_label: string;
}

export interface NdaAcceptBody {
  id: string;
  name: string;
  company: string;
  email: string;
  text_version: string;
  accepted: true;
}

/** Answer of an acceptance, the same for the first and for a repeated request. */
export interface NdaAccepted {
  v: 1;
  ok: true;
  id: string;
  text_version: string;
  accepted_at: string;
}

/** changed: another text is in force now, or the id was used with other values. */
export type NdaError = 'bad_request' | 'changed' | 'rate_limited' | 'turnstile_failed' | 'unavailable';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The form of nda_texts.text_id; the need of quote.nda in flags/registry.ts repeats it (that file has no imports). */
export const NDA_TEXT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,55}$/;
export const NDA_VERSION_RE = new RegExp(`${NDA_TEXT_ID_RE.source.slice(0, -1)}\\.[a-z]{2}$`);
/** Characters of a name; workers/ops/test/nda proves that the PDF font has all of them. */
export const NDA_NAME_RE = /^[A-Za-z0-9\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u017f\u0218-\u021b\u1e80-\u1e85\u1e9e\u0386\u0388-\u038a\u038c\u038e-\u03a1\u03a3-\u03ce\u0400-\u045f\u0490\u0491 .,'!\u2019\u2018\u201c\u201d\u201e\u00ab\u00bb&()+/\u2013\u2014-]+$/u;
const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

/** A name or company as it is stored and printed, or null when it is empty, too long or has a sign we do not print. */
export function cleanPartyText(v: unknown, max: number): string | null {
  // The raw length is limited first, so that nobody makes us work on a long text.
  if (typeof v !== 'string' || v.length > max * 4) return null;
  const text = v.normalize('NFC').replace(/[ \t\r\n\u00a0]+/g, ' ').trim();
  if (text === '' || text.length > max || !NDA_NAME_RE.test(text) || !/[\p{L}\p{N}]/u.test(text)) return null;
  return hasWebAddress(text) ? null : text;
}

/** The address in lower case, or null. ASCII only: nothing that could be read as a second address or a header. */
export function cleanNdaEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const email = v.trim().toLowerCase();
  return email.length <= NDA_LIMITS.email && EMAIL_RE.test(email) ? email : null;
}

/** The checked body of an acceptance, or null. */
export function ndaAcceptBody(x: unknown): NdaAcceptBody | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return null;
  const b = x as Record<string, unknown>;
  const name = cleanPartyText(b.name, NDA_LIMITS.name);
  const company = cleanPartyText(b.company, NDA_LIMITS.company);
  const email = cleanNdaEmail(b.email);
  if (b.accepted !== true || !name || !company || !email) return null;
  if (typeof b.id !== 'string' || !UUID_RE.test(b.id) || typeof b.text_version !== 'string' || !NDA_VERSION_RE.test(b.text_version)) return null;
  return { id: b.id, name, company, email, text_version: b.text_version, accepted: true };
}

export function isNdaText(x: unknown): x is NdaText {
  const b = x as Partial<NdaText> | null;
  return typeof b === 'object' && b !== null && b.v === 1
    && [b.text_version, b.language, b.title, b.body, b.accept_label].every((s) => typeof s === 'string' && s !== '');
}

export function isNdaAccepted(x: unknown): x is NdaAccepted {
  const b = x as Partial<NdaAccepted> | null;
  return typeof b === 'object' && b !== null && b.v === 1 && b.ok === true && typeof b.id === 'string' && typeof b.text_version === 'string' && typeof b.accepted_at === 'string';
}

/** The paragraphs of a text, headings marked. */
export function ndaParagraphs(body: string): Array<{ heading: boolean; text: string }> {
  return body.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => (p.startsWith('# ') ? { heading: true, text: p.slice(2).trim() } : { heading: false, text: p }));
}
