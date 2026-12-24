// Route tender_alert: a saved-search mail of TED, the EU tender portal. Each notice becomes a row of the tenders table
// (Tender Monitor), after a person confirmed it or for an authenticated sender in mode 'auto' (the Workflow decides).
//
// Rules
//   - A notice is a link to ted.europa.eu/.../notice/... with a publication number, or a number like 123456-2026 in
//     the text. The stored address is built from the number; no address of the mail is kept.
//   - Only new rows: a notice that is in the table (found by the daily scan, whatever its country) is not touched. The
//     scan may name a row by another id of the notice; its address then holds the publication number.
//   - A row is stored as (EU, ted-<number>). When the scan finds the notice later, it takes this row over
//     (adoptAlertRows in api/tender-scan.js, by country_code, portal_name and tender_reference).
//   - The title is the link text, else the rest of the line, else the line before. It is mail text: shown as text only.
//     Country and deadline are not guessed.
// Layout unverified (24 December 2026): no real mail was available and the sender address is not published. A mail that
// does not fit goes to "needs review". The number and link format are those the scanner uses (lib/connectors/ted.js).

import { scoreTender } from '../../../../lib/scoring.js';
import type { Db } from '../db/postgrest';
import type { RouteHandler, RouteMail } from './handlers';

const MAX_NOTICES = 50;
const TITLE_MAX = 300;
const NUMBER = /\b0*(\d{4,8}-20\d{2})\b/;

export interface TenderNotice {
  number: string;
  title: string;
}

function cleanTitle(text: string): string | null {
  const t = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(new RegExp(NUMBER.source, 'g'), ' ')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s:;,.|\-–—•*]+|[\s:;,|\-–—•*]+$/g, '');
  return t.length >= 8 ? t.slice(0, TITLE_MAX) : null;
}

/** The number of a TED notice address, or null. */
export function tedNumber(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'ted.europa.eu') return null;
  return /^\/(?:[a-z]{2}\/)?notice\/(?:-\/detail\/)?0*(\d{4,8}-20\d{2})(?:\/|$)/.exec(url.pathname)?.[1] ?? null;
}

export function readTenderNotices(mail: Pick<RouteMail, 'text' | 'links'>): TenderNotice[] {
  const found = new Map<string, string | null>();
  const add = (number: string, title: string | null) => {
    if (!found.has(number) ? found.size < MAX_NOTICES : !found.get(number)) found.set(number, title);
  };
  for (const l of mail.links) {
    const number = tedNumber(l.href);
    if (number) add(number, cleanTitle(l.text));
  }
  const lines = mail.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, i) => {
    const number = NUMBER.exec(line)?.[1];
    if (!number) return;
    const before = i > 0 && !NUMBER.test(lines[i - 1]) ? cleanTitle(lines[i - 1]) : null;
    add(number, cleanTitle(line) ?? before);
  });
  return [...found].map(([number, title]) => ({ number, title: title ?? `TED notice ${number}` }));
}

/** The address the scan stores too (tedNoticeUrl in lib/connectors/ted.js). */
const noticeUrl = (number: string): string => `https://ted.europa.eu/en/notice/-/detail/${number}`;

/** Rows for the notices that are not in the table yet. */
export async function storeTenders(db: Db, notices: readonly TenderNotice[]): Promise<{ created: number; known: number }> {
  if (notices.length === 0) return { created: 0, known: 0 };
  const refs = notices.flatMap((n) => [`ted-${n.number}`, `ted-${n.number.padStart(13, '0')}`]);
  const rows = await db.select<{ tender_reference: string }>('tenders', { columns: 'tender_reference', filters: [['tender_reference', 'in', refs]], limit: 1000 });
  const byUrl = await db.select<{ portal_url: string }>('tenders', { columns: 'portal_url', filters: [['portal_url', 'in', notices.map((n) => noticeUrl(n.number))]], limit: 1000 });
  const known = new Set([...rows.map((r) => String(r.tender_reference).replace(/^ted-0*/, '')), ...byUrl.map((r) => tedNumber(r.portal_url))]);
  const fresh = notices.filter((n) => !known.has(n.number));
  if (fresh.length > 0) {
    await db.insert(
      'tenders',
      fresh.map((n) => {
        const s = scoreTender({ title: n.title });
        return {
          country_code: 'EU',
          country_name: 'European Union',
          portal_name: 'TED (e-mail alert)',
          portal_url: noticeUrl(n.number),
          tender_reference: `ted-${n.number}`,
          title: n.title,
          cpv_codes: [],
          relevance_score: s.score,
          matched_keywords: s.matchedKeywords,
          matched_cpv: [],
          is_relevant: s.isRelevant,
        };
      }),
      { onConflict: ['country_code', 'tender_reference'] },
    );
  }
  return { created: fresh.length, known: notices.length - fresh.length };
}

function noticesOf(parsed: Record<string, unknown>): TenderNotice[] {
  const list = Array.isArray(parsed.notices) ? parsed.notices : [];
  return list.filter((n): n is TenderNotice => typeof n?.number === 'string' && NUMBER.test(n.number) && typeof n.title === 'string');
}

export const tenderAlert: RouteHandler = {
  parse(mail) {
    const notices = readTenderNotices(mail);
    return notices.length > 0 ? { parsed: { notices }, count: notices.length, what: 'tender notices' } : null;
  },
  apply: (db, parsed) => storeTenders(db, noticesOf(parsed)),
};
