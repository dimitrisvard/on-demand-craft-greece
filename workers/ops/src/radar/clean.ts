// Words of a public notice (roadmap WP 10.2). A notice is written by strangers and its words can end up in a mail: every
// value that is stored went through here. Pure.

import { decodeEntities } from '../outreach/page';
import { nameKey } from '../outreach/suppression';
import { cleanValue } from '../marketplace/parse';

const NAME_MAX = 80;

/** One line without markup, links, addresses, line breaks and invisible characters; null when nothing is left. */
export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = cleanValue(decodeEntities(v.slice(0, 1000)).replace(/<[^>]*>/g, ' ').replace(/[<>{}[\]`*|\\\u201c\u201d\u201e\u00ab\u00bb"]+/g, ' '), max);
  return /[\p{L}\p{N}]/u.test(s) ? s : null;
}

/** The company as the notice names it, without the number some portals add ("Example Ltd_6108"); null when it cannot be one. */
export function companyName(v: unknown): string | null {
  const s = cleanText(typeof v === 'string' ? v.replace(/_\d+\s*$/, '') : v, NAME_MAX + 1);
  return s && s.length >= 2 && s.length <= NAME_MAX ? s : null;
}

export const companyKey = (name: string): string => nameKey(name) ?? name.toLowerCase();

/** A town: letters only, "LYON CEDEX 03" as "Lyon"; null when it looks like anything else. */
export function placeName(v: unknown): string | null {
  if (typeof v !== 'string' || /[@<>{}]|:\/\/|www\./i.test(v)) return null;
  const s = cleanText(v, 60)?.replace(/\s+cedex\b.*$/i, '').trim();
  if (!s || !/^\p{L}[\p{L}\p{M}' .-]{1,40}$/u.test(s)) return null;
  if (s !== s.toUpperCase()) return s;
  return s.length <= 3 ? s : s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

/** '2026-12-24+01:00' to '2026-12-24'; null for anything that is no day. */
export function day(v: unknown): string | null {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})(?:T.*|Z|[+-]\d{2}:\d{2})?$/.exec(v) : null;
  return m && !Number.isNaN(Date.parse(m[1])) && new Date(m[1]).toISOString().startsWith(m[1]) ? m[1] : null;
}
