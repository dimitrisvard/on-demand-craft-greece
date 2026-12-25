// Requests of marketplaces that arrive as notification mails (roadmap WP 6.1; table techpilot_rfqs): the marketplaces,
// the shape a mail is read into (inbound_emails.parsed), the reasons why something could not be read, and the facts the
// fit rules look at. Pure; the Workers and the dashboard load it. The mail layouts and the parser are in
// workers/ops/src/marketplace/.
//
// Rules
//   - Every value is text of an untrusted mail, cleaned and cut by the parser. It is shown as text and never followed.
//   - `facts` holds the values as written. Numbers are read from them here, on every use; what cannot be read is null
//     ("not checked"), never guessed.
//   - The system never submits an offer, signs in or opens a link of a marketplace: the owner does.

import type { DraftChannel } from './drafts';
import { factsOfMail, toleranceMm, type RequestFacts } from './request-facts';

export const TECHPILOT_FLAG = 'agent.techpilot' as const;

interface Marketplace {
  label: string;
  /** Its own hosts, with their subdomains: only a link to one of them becomes a button. */
  hosts: readonly string[];
  /** Where the button leads when the mail had no usable link. */
  home: string;
  /** Hand-over channel of its offers. */
  channel: Extract<DraftChannel, 'techpilot_offer'>;
}

/** A second source (for example a request service of a directory) = one entry here, one layout in
 *  workers/ops/src/marketplace/layouts.ts, its route in INTAKE_ROUTES and its draft channel. */
export const MARKETPLACES = {
  techpilot: { label: 'Techpilot', hosts: ['techpilot.net', 'techpilot.com', 'techpilot.de'], home: 'https://www.techpilot.com/', channel: 'techpilot_offer' },
} as const satisfies Record<string, Marketplace>;
export type MarketplaceKey = keyof typeof MARKETPLACES;

export function isMarketplace(v: unknown): v is MarketplaceKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(MARKETPLACES, v);
}

export const PLATFORM_FACTS = { process: 'Process', material: 'Material', quantity: 'Quantity', dimensions: 'Size', tolerance: 'Tolerance', drawing: 'Drawing', country: 'Country', deadline: 'Deadline' } as const;
export type PlatformFact = keyof typeof PLATFORM_FACTS;
export const PLATFORM_FACT_KEYS = Object.keys(PLATFORM_FACTS) as readonly PlatformFact[];
export type PlatformFacts = Partial<Record<PlatformFact, string>>;

/** Requests taken from one mail at most. */
export const REQUESTS_PER_MAIL = 50;

export interface PlatformRequest {
  /** The marketplace's own number; with the marketplace it is the key of the row. */
  number: string;
  title: string;
  facts: PlatformFacts;
  /** YYYY-MM-DD, or null: none given or not readable (then facts.deadline has the text). */
  deadline: string | null;
  /** Checked address on the marketplace's own host, or null. */
  url: string | null;
}

/** Why a mail, or one entry of it, could not be read. */
export const UNREAD_REASONS = {
  no_text: 'the mail has no text',
  unknown_layout: 'no line with a request number was found, so the layout is not the one we know',
  number_not_first: 'details stand before the first request number, so it is not clear which request they belong to',
  number_not_readable: 'the request number does not look like one',
  number_repeated: 'the same request number again with other details; the first ones were kept',
  no_details: 'a request number without title, process or material',
  too_many: `more than ${REQUESTS_PER_MAIL} requests in one mail; the rest was left out`,
  too_long: 'the mail is too long; its end was not read',
} as const;
export type UnreadReason = keyof typeof UNREAD_REASONS;

/** Position of the entry in the mail (from 1) and the reason. */
export interface UnreadEntry {
  entry: number;
  reason: UnreadReason;
}

/** inbound_emails.parsed of a marketplace mail. */
export interface PlatformReading extends Record<string, unknown> {
  marketplace: MarketplaceKey;
  inbound_email_id: string;
  requests: PlatformRequest[];
  unread: UnreadEntry[];
  /** Set when nothing could be read. */
  problem?: UnreadReason;
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isUnreadReason = (v: unknown): v is UnreadReason => typeof v === 'string' && Object.prototype.hasOwnProperty.call(UNREAD_REASONS, v);

function isRequest(v: unknown): v is PlatformRequest {
  return isObj(v) && typeof v.number === 'string' && v.number !== '' && typeof v.title === 'string' && isObj(v.facts)
    && (v.deadline === null || typeof v.deadline === 'string') && (v.url === null || typeof v.url === 'string');
}

/** The stored reading, or null when the row holds something else. */
export function platformReading(parsed: unknown): PlatformReading | null {
  if (!isObj(parsed) || !isMarketplace(parsed.marketplace) || !Array.isArray(parsed.requests) || !Array.isArray(parsed.unread)) return null;
  return {
    marketplace: parsed.marketplace,
    inbound_email_id: String(parsed.inbound_email_id ?? ''),
    requests: parsed.requests.filter(isRequest),
    unread: parsed.unread.filter((u): u is UnreadEntry => isObj(u) && typeof u.entry === 'number' && isUnreadReason(u.reason)),
    ...(isUnreadReason(parsed.problem) ? { problem: parsed.problem } : {}),
  };
}

// ----- numbers of the texts -----

/** The first whole number: '1.000 pcs' and '1,000' are 1000; '2.5' or '2 kg' is no quantity. */
export function quantityOf(text: string | undefined): number | null {
  const m = /^\D{0,20}?(\d{1,3}(?:[.,'\u2019 ]\d{3})+|\d{1,7})(?![\d.,]*\d)\s*([a-z\u00b5]*)/i.exec(text ?? '');
  if (!m || /^(kg|g|t|to|tons?|tonnen|m|mm|cm|lfm|m2)$/i.test(m[2])) return null;
  const n = Number(m[1].replace(/\D/g, ''));
  return Number.isSafeInteger(n) && n > 0 && n <= 10_000_000 ? n : null;
}

/** A group of three digits after a mark or a space: '2.500' is 2500 or 2.5, '1 200' is 1200 or two sizes. */
const TWO_READINGS = /(?<![\d.,])(?!0[.,])\d{1,3}[.,'\u2019\s]\d{3}(?!\d)|\d{6}/;

/** '40 x 40 x 120 mm' or 'Ø 40 x 120 mm' in mm; null without a unit, or when a number has two readings. */
export function sizeOf(text: string | undefined): number[] | null {
  const s = (text ?? '').slice(0, 100);
  const unit = /\d\s*(mm|cm)\b/i.exec(s)?.[1].toLowerCase();
  if (!unit || TWO_READINGS.test(s)) return null;
  const list = (s.match(/\d{1,5}(?:[.,]\d{1,3})?/g) ?? []).slice(0, 3).map((n) => Number(n.replace(',', '.')) * (unit === 'cm' ? 10 : 1));
  return list.length > 0 && list.every((n) => n > 0) ? list : null;
}

/** Words of the mail -> the process codes of the quote form; the first match counts. null = the form does not offer it. */
const PROCESS_WORDS: ReadonlyArray<readonly [RegExp, string | null]> = [
  [/3d[- ]?(print|druck)|additiv|\b(sls|slm|fdm)\b|laser[- ]?(sinter|melt|strahlschmelz|schmelz)/i, '3d-printing'],
  [/laser.*(cut|schneid|schnitt)|(cut|schneid|schnitt).*laser|laser[- ]?(teil|part)|^\W*laser\W*$/i, 'laser-cutting'],
  [/laser[- ]?(beam|strahl)?[- ]?(weld|schwei|engrav|gravi|mark|beschrift|hard|h\u00e4rt)/i, null],
  [/inject|spritzgie|spritzgu/i, 'injection-molding'],
  [/\bturn(ing|ed)|\bdreh/i, 'turning'],
  [/milling|milled|fr\u00e4s|fraes|\bcnc\b|machin|zerspan/i, 'cnc-milling'],
  [/sheet|blech|bending|kant(en|teil)/i, 'sheet-metal'],
];

/** What the fit rules look at. A process the form does not offer stays a word of its own ("not offered"). A drawing the
 *  mail does not mention is not known: it may lie behind the sign-in. */
export function factsOfPlatform(r: { title: string; facts: PlatformFacts }): RequestFacts {
  const f = r.facts;
  const said = f.process ?? '';
  const codeOf = (text: string) => PROCESS_WORDS.find(([re]) => re.test(text))?.[1];
  const code = codeOf(said) ?? (said || codeOf(r.title) || '');
  const value = (v: unknown) => ({ value: v ?? null });
  const base = factsOfMail({ country: value(f.country), parts: [{ name: r.title, process_hint: code, material: value(f.material), quantity: value(quantityOf(f.quantity)), tolerance: value(f.tolerance) }] }, [], null);
  const drawing = f.drawing === undefined ? null : !/^(no|none|nein|keine?|0|-|n\/a)\b|^-$/i.test(f.drawing);
  return { ...base, parts: base.parts.map((p) => ({ ...p, size_mm: sizeOf(f.dimensions), tolerance_mm: toleranceMm(f.tolerance), drawing })) };
}
