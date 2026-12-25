// Reads the requests out of a marketplace's notification mail (roadmap WP 6.1). Pure: text in, values out; no model, no
// request to any address. The marketplace is a parameter; its layout is in layouts.ts.
//
// Rules
//   - The mail is untrusted. Length, lines, entries and every value are cut; the time grows with the length only.
//     Values lose control and direction characters, web and mail addresses, and the dots of anything that looks like a
//     host, so that no chat program turns them into a link.
//   - A link counts only when it is https, on the marketplace's own host, without a user name or port, and belongs to
//     the request by its number (in the address or in the text of the link). The fragment and every query parameter
//     without the number are dropped: they may sign somebody in or lead elsewhere. When a dropped parameter was needed
//     to find the request, the link is not used at all. A path that looks like a sign-in, or has a long piece that
//     may be a sign-in token, is not used either: the button then opens the marketplace's home page.
//   - Nothing is lost silently: each entry that cannot be read is listed with a reason, and a mail without a readable
//     request says why (problem). A number that continues in a way we do not know is not cut to its beginning, and a
//     number that comes twice with different values is listed.
//   - A field belongs to the number line above it. When fields stand before the first number, that rule does not hold for
//     this mail, so nothing is taken from it. The header lines of a forwarded mail are no fields.
//   - A label without a value takes the line right below it, unless that line is a label, a contact or empty.
//   - A date that has two readings (05/06/2026) or none stays unread; the text is kept beside it.

import {
  MARKETPLACES, PLATFORM_FACT_KEYS, REQUESTS_PER_MAIL, type MarketplaceKey, type PlatformReading, type PlatformRequest, type UnreadEntry, type UnreadReason,
} from '../../../shared/src/business/marketplaces';
import type { RouteMail } from '../intake-routes/handlers';
import { LAYOUTS, type LayoutField } from './layouts';

const TEXT_MAX = 200_000;
const LINES_MAX = 5_000;
const LINE_MAX = 500;
const TITLE_MAX = 90;
const FACT_MAX = 120;
const URL_MAX = 500;
/** A piece of a path this long, without the request number, is taken for a sign-in token unless it is a UUID or words. */
const TOKEN_MIN = 20;
const WORDS = /^[a-z]{1,20}([-_][a-z]{1,20})+$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SIGN_IN = /(log|sign)[-_]?in|anmeld|\bsso\b|\bauth|token|ticket/i;

// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/g;

/** One line of plain text that no chat program turns into a link or a mention. */
export function cleanValue(raw: string, max = FACT_MAX): string {
  return raw
    .slice(0, LINE_MAX)
    .replace(INVISIBLE, ' ')
    .replace(/\b[a-z][a-z0-9+.-]{1,20}:\/\/\S*/gi, ' ')
    .replace(/[^\s@]{1,64}@[^\s@]{1,190}/g, ' ')
    // Every dot (also the ones browsers read as a dot) that a word in any script follows: 'evil.com', 'x.рф', 'x.xn--p1ai'.
    .replace(/(?<=[\p{L}\p{N}\p{M}-])[.\u2024\u3002\uff0e\uff61](?=\p{L}[\p{L}\p{M}])/gu, ' ')
    .replace(/@/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** 'tp 1234567' -> 'TP-1234567', '2026/12345' as it is; null when the text does not begin with a request number, or when
 *  the number may go on ('1234 5678'): its beginning alone would make different requests the same one. */
export function requestNumber(text: string): string | null {
  const s = text.replace(INVISIBLE, '').trim().slice(0, 80);
  const m = /^#?([a-z]{1,5})?[- ]?(\d{4,12}(?:[-/.]\d{1,12}){0,2})(?![\p{L}\p{N}_-]|[^\s\p{L}\p{N}(][\p{L}\p{N}])/iu.exec(s);
  if (!m || /^\s*[^\s\p{L}\p{N}(]?\s*\d/u.test(s.slice(m[0].length)) || /^20\d\d([-/.]\d{1,2}){2}$/.test(m[2])) return null;
  return `${m[1] ? `${m[1].toUpperCase()}-` : ''}${m[2]}`;
}

const MONTHS: readonly string[] = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const GERMAN: Readonly<Record<string, string>> = { 'mär': 'mar', mrz: 'mar', mai: 'may', okt: 'oct', dez: 'dec' };

/** YYYY-MM-DD of the first date in a text, or null when there is none or it has two readings. */
export function readDay(text: string): string | null {
  const s = text.slice(0, 80).toLowerCase();
  const day = (y: string, m: number, d: string): string | null => {
    const iso = `${y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`;
    const at = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === iso ? iso : null;
  };
  let m = /(?<!\d)(20\d\d)-(\d\d)-(\d\d)(?!\d)/.exec(s);
  if (m) return day(m[1], Number(m[2]), m[3]);
  m = /(?<!\d)(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d\d)(?!\d)/.exec(s);
  if (m) return day(m[3], Number(m[2]), m[1]);
  m = /(?<!\d)(\d{1,2})\/(\d{1,2})\/(20\d\d)(?!\d)/.exec(s);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a > 12 || a === b ? day(m[3], b, m[1]) : b > 12 ? day(m[3], a, m[2]) : null;
  }
  m = /(?<!\d)(\d{1,2})(?:\.|st|nd|rd|th)?\s([a-zä]{3,9})\.?,?\s(20\d\d)(?!\d)/.exec(s);
  const month = m ? m[2].slice(0, 3) : '';
  const at = MONTHS.indexOf(GERMAN[month] ?? month);
  return m && at >= 0 ? day(m[3], at + 1, m[1]) : null;
}

const HARMLESS_PARAM = /^(utm_[a-z]+|lang|language|locale)$/i;

/** The address behind the button for a request, or null (see the rules). `named`: the text of the link has the number. */
export function requestUrl(marketplace: MarketplaceKey, href: string, number: string, named: boolean): string | null {
  if (href.length > URL_MAX) return null;
  let url: URL;
  let path: string;
  try {
    url = new URL(href);
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (!MARKETPLACES[marketplace].hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  const digits = number.replace(/^[A-Z]+-/, '');
  const has = (s: string) => hasNumber(s, digits);
  if (/\/\/|\\|:/.test(path) || SIGN_IN.test(path) || path.split('/').some((p) => looksLikeToken(p, digits))) return null;
  let dropped = false;
  for (const [key, value] of [...url.searchParams]) {
    if (value.length <= 40 && has(value) && /^[\w -]+$/.test(value)) continue;
    url.searchParams.delete(key);
    dropped ||= !HARMLESS_PARAM.test(key);
  }
  url.hash = '';
  return has(path) || has(url.search) || (named && !dropped) ? url.href : null;
}

function looksLikeToken(piece: string, digits: string): boolean {
  const rest = piece.split(digits).join('').replace(/^[-_.]+|[-_.]+$/g, '');
  return rest.length >= TOKEN_MIN && !UUID.test(rest) && !WORDS.test(rest);
}

/** The digits of a number stand alone in the text. */
function hasNumber(text: string, digits: string): boolean {
  for (let at = text.indexOf(digits); at >= 0; at = text.indexOf(digits, at + 1)) {
    if (!/\d/.test(text[at - 1] ?? '') && !/\d/.test(text[at + digits.length] ?? '')) return true;
  }
  return false;
}

interface Block {
  entry: number;
  number: string | null;
  values: Partial<Record<LayoutField, string>>;
}

const HEADER_LINE = /^(from|von|sent|gesendet|to|an|cc|date|datum)\s*:/i;
/** 'Contact: ...', an address or a phone number: not the value of the label above it. */
const NOT_A_VALUE = /^[^:]{1,40}:(\s|$)|@|\+\d[\d ()-]{7,}/;

/** The labelled lines, one block per number line; null when fields stand before the first number (see the rules). */
function readBlocks(marketplace: MarketplaceKey, text: string): Block[] | null {
  const fields = new Map<string, LayoutField>();
  for (const [field, words] of Object.entries(LAYOUTS[marketplace].labels)) for (const w of words) fields.set(w, field as LayoutField);
  const lines = text.slice(0, TEXT_MAX).split(/\r?\n/, LINES_MAX).map((l) => l.slice(0, LINE_MAX).replace(/^[\s>*•·|-]+/, '').trim());
  const inHeader = (i: number): boolean => {
    for (const step of [-1, 1]) for (let n = 1; n <= 4 && lines[i + step * n]; n++) if (HEADER_LINE.test(lines[i + step * n])) return true;
    return false;
  };
  const labelled = lines.map((line, i) => {
    const at = line.indexOf(':');
    if (at < 1 || at > 40) return null;
    const field = fields.get(line.slice(0, at).replace(INVISIBLE, '').trim().toLowerCase().replace(/\.$/, ''));
    return field && !(field === 'title' && inHeader(i)) ? { field, value: line.slice(at + 1).trim() } : null;
  });
  const blocks: Block[] = [];
  const first = labelled.find(Boolean);
  if (first && first.field !== 'number' && labelled.some((l) => l?.field === 'number')) return null;
  labelled.forEach((l, i) => {
    if (!l) return;
    const below = labelled[i + 1] === null ? lines[i + 1] : '';
    const value = l.value || (NOT_A_VALUE.test(below) ? '' : below);
    if (l.field === 'number') blocks.push({ entry: blocks.length + 1, number: requestNumber(value), values: {} });
    const block = blocks[blocks.length - 1];
    if (block && l.field !== 'number' && !block.values[l.field]) block.values[l.field] = value;
  });
  return blocks;
}

function requestOf(number: string, values: Block['values']): PlatformRequest | null {
  const facts: PlatformRequest['facts'] = {};
  for (const key of PLATFORM_FACT_KEYS) {
    const v = cleanValue(values[key] ?? '');
    if (v) facts[key] = v;
  }
  const title = cleanValue(values.title ?? '', TITLE_MAX) || [facts.process, facts.material].filter(Boolean).join(', ').slice(0, TITLE_MAX);
  return title ? { number, title, facts, deadline: facts.deadline ? readDay(facts.deadline) : null, url: null } : null;
}

export function readMarketplaceMail(marketplace: MarketplaceKey, mail: Pick<RouteMail, 'id' | 'text' | 'links'>): PlatformReading {
  const found = new Map<string, PlatformRequest>();
  const unread: UnreadEntry[] = [];
  const blocks = readBlocks(marketplace, mail.text);
  if (blocks === null) return { marketplace, inbound_email_id: mail.id, requests: [], unread: [], problem: 'number_not_first' };
  for (const b of blocks) {
    const request = b.number === null ? null : requestOf(b.number, b.values);
    const before = request && found.get(request.number);
    if (request && before) {
      // A summary and the full entry of one request add up; a value that differs is not dropped without a word.
      const differs = request.title !== before.title || PLATFORM_FACT_KEYS.some((k) => request.facts[k] && before.facts[k] && request.facts[k] !== before.facts[k]);
      if (!differs) found.set(request.number, { ...before, facts: { ...request.facts, ...before.facts }, deadline: before.deadline ?? request.deadline });
      else if (unread.length < REQUESTS_PER_MAIL) unread.push({ entry: b.entry, reason: 'number_repeated' });
      continue;
    }
    if (request && found.size >= REQUESTS_PER_MAIL) {
      unread.push({ entry: b.entry, reason: 'too_many' });
      break;
    }
    if (request) found.set(request.number, request);
    else if (unread.length < REQUESTS_PER_MAIL) unread.push({ entry: b.entry, reason: b.number === null ? 'number_not_readable' : 'no_details' });
  }
  if (mail.text.length > TEXT_MAX || mail.text.split('\n', LINES_MAX + 1).length > LINES_MAX) unread.push({ entry: blocks.length + 1, reason: 'too_long' });
  const links = [...mail.links, ...[...mail.text.slice(0, TEXT_MAX).matchAll(/https:\/\/[^\s<>"')\]]{4,500}/g)].slice(0, 200).map((m) => ({ href: m[0].replace(/[.,;]+$/, ''), text: '' }))];
  for (const r of found.values()) {
    const digits = r.number.replace(/^[A-Z]+-/, '');
    for (const l of links) {
      r.url = requestUrl(marketplace, l.href, r.number, hasNumber(l.text, digits));
      if (r.url) break;
    }
  }
  const problem: UnreadReason | null = found.size > 0 ? null : (blocks.length > 0 ? (unread[0]?.reason ?? 'no_details') : (mail.text.trim() ? 'unknown_layout' : 'no_text'));
  return { marketplace, inbound_email_id: mail.id, requests: [...found.values()], unread, ...(problem ? { problem } : {}) };
}
