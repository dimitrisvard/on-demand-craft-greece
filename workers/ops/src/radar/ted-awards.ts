// Source ted_awards (roadmap WP 10.2): winners of public contracts for goods, from the search service of TED. One request a
// page, no key.
//
//   findAwards(fetch, { countries, from })   the winners in these countries since that day
//   readAward(notice)                        one notice; pure
//
// What the service answers (checked against the live service on 25 Dec 2026; recorded notices: test/radar/fixtures)
//   - winner-name holds the winners only, one entry for every lot won, so one company can stand there many times. The
//     same text can stand there in several languages; the entries of one language are used.
//   - winner-country, -email, -size and the like hold every bidder and are in another order: never used.
//   - organisation-*-tenderer are parallel lists over all bidders. A fact of a winner is the entry at the place of its name,
//     and only when both lists have the same length. The service leaves empty entries out, so shorter lists are common:
//     then the fact is not known.
//   - A notice without a winner has no winner-name.
//   - notice-title is "Country – name of the CPV code – title", and only the title is written by the buyer.
//
// Rules
//   - Names of persons are dropped here and only counted. Addresses and company numbers are read for the domain (numbers not
//     at all) and never returned: the number of a Swedish sole trader is a personal one.
//   - A name that stands twice in the list of bidders with two countries is nobody's: skipped.

import { CC3, TED_SEARCH_URL, tedNoticeUrl } from '../../../../lib/connectors/ted.js';
import { CUSTOMER_LANGUAGES, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import { cleanText, companyKey, companyName, day, placeName } from './clean';
import { canBePerson, ownDomain, sizeOf, type Size } from './rules';
import type { Find, FoundBatch } from './sources';

/** CPV: agricultural, medical, transport, emergency and security vehicles, laboratory, industrial, mining and construction
 *  machinery. A code finds everything below it. 33100000 instead of the whole division 33: that one is mostly medicines. */
const CPV = ['16000000', '33100000', '34000000', '35110000', '38000000', '42000000', '43000000'];
const AWARDS = ['can-standard', 'can-social', 'can-desg', 'can-tran'];
const FIELDS = [
  'publication-number', 'notice-title', 'notice-type', 'publication-date', 'buyer-city', 'contract-nature-main-proc', 'winner-name', 'winner-decision-date', 'contract-conclusion-date',
  'result-value-notice', 'result-value-cur-notice', 'organisation-name-tenderer', 'organisation-country-tenderer', 'organisation-email-tenderer',
  'organisation-internet-address-tenderer', 'BT-165-Organization-Company',
];
const PAGE = 250;
const PAGES = 2;
const TIMEOUT_MS = 30_000;
const BODY_MAX = 12 * 1024 * 1024;
const WINNERS_MAX = 40;
const EVENT_DAYS = 120;

const TO_CC3: Readonly<Record<string, string>> = { ...CC3, GB: 'GBR' };
const FROM_CC3: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(TO_CC3).map(([two, three]) => [three, two]));
const TED_LANGUAGE: Readonly<Record<CustomerLanguage, string>> = { cs: 'ces', da: 'dan', de: 'deu', en: 'eng', es: 'spa', fi: 'fin', fr: 'fra', hu: 'hun', it: 'ita', nb: 'eng', nl: 'nld', pl: 'pol', pt: 'por', sv: 'swe' };

type Notice = Record<string, unknown>;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []);
/** The entries of one language: the longest list. */
const texts = (v: unknown): unknown[] => (v && typeof v === 'object' && !Array.isArray(v) ? Object.values(v).map(list).reduce((a, b) => (b.length > a.length ? b : a), []) : list(v));
const words = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
/** The one value of a list, or null when they differ. */
const same = <T>(v: T[]): T | null => (v.length > 0 && v.every((x) => x === v[0]) ? v[0] : null);

export interface AwardReading {
  finds: Find[];
  persons: number;
  winners: number;
}

export function readAward(n: Notice): AwardReading {
  const out: AwardReading = { finds: [], persons: 0, winners: 0 };
  const ref = words(n['publication-number']);
  const names = [...new Set(texts(n['winner-name']).map(words).filter(Boolean))].slice(0, WINNERS_MAX);
  if (!/^\d{1,8}-\d{4}$/.test(ref) || !AWARDS.includes(String(n['notice-type'])) || names.length === 0) return out;
  out.winners = names.length;

  const bidders = texts(n['organisation-name-tenderer']).map(words);
  const parallel = (key: string): unknown[] | null => {
    const v = texts(n[key]);
    return v.length === bidders.length ? v : null;
  };
  const countries = parallel('organisation-country-tenderer');
  const everywhere = same(texts(n['organisation-country-tenderer']));
  const emails = parallel('organisation-email-tenderer');
  const sites = parallel('organisation-internet-address-tenderer');
  const sizes = parallel('BT-165-Organization-Company');

  const titles = (n['notice-title'] ?? {}) as Record<string, unknown>;
  const parts = (l: string): string[] => words(titles[l]).split(' – ');
  const what: Partial<Record<CustomerLanguage, string>> = {};
  for (const l of CUSTOMER_LANGUAGES) {
    const label = cleanText(parts(TED_LANGUAGE[l])[1], 160);
    if (label) what[l] = label;
  }
  const published = day(n['publication-date']);
  const day1 = same(list(n['winner-decision-date']).map(day)) ?? same(list(n['contract-conclusion-date']).map(day));
  // A date long before the notice (a framework of last year, a typing error) is no news: then the day of the notice counts.
  const age = published && day1 ? (Date.parse(published) - Date.parse(day1)) / 86_400_000 : -1;
  const decided = age >= 0 && age <= EVENT_DAYS ? day1 : null;
  const town = same(texts(n['buyer-city']).map(placeName));
  const value = Number(n['result-value-notice']);
  const currency = String(n['result-value-cur-notice']);
  const oneValue = names.length === 1 && Number.isFinite(value) && value > 0 && /^[A-Z]{3}$/.test(currency);

  const seen = new Set<string>();
  for (const raw of names) {
    const at = bidders.flatMap((b, i) => (b === raw ? [i] : []));
    const three = countries && at.length > 0 ? same(at.map((i) => countries[i])) : everywhere;
    const country = typeof three === 'string' ? FROM_CC3[three] : undefined;
    const name = companyName(raw);
    if (!country || !name) continue;
    const of = (v: unknown[] | null): unknown => (v && at.length > 0 ? v[at[0]] : null);
    const size: Size | null = sizeOf(of(sizes));
    if (canBePerson(name, size)) {
      out.persons++;
      continue;
    }
    const key = companyKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const domain = ownDomain(of(sites), of(emails), name);
    out.finds.push({
      source_ref: ref, source_url: tedNoticeUrl(ref), company_name: name, company_key: key, country, domain, website: domain ? `https://${domain}/` : null, what,
      title: cleanText(parts('eng').slice(2).join(' – '), 300), place: town, event_on: decided, published_on: published,
      value_amount: oneValue ? value : null, value_currency: oneValue ? currency : null, size, problem: words(n['contract-nature-main-proc']) === 'supplies' ? null : 'not_goods',
    });
  }
  return out;
}

async function page(fetchImpl: typeof fetch, body: Record<string, unknown>): Promise<Notice[]> {
  const res = await fetchImpl(TED_SEARCH_URL, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`ted_http_${res.status}`);
  }
  const text = await res.text();
  if (text.length > BODY_MAX) throw new Error('ted_too_large');
  const v = JSON.parse(text) as { notices?: unknown };
  if (!Array.isArray(v.notices)) throw new Error('ted_answer');
  return v.notices.filter((x): x is Notice => x !== null && typeof x === 'object');
}

export async function findAwards(fetchImpl: typeof fetch, o: { countries: readonly string[]; from: string }): Promise<FoundBatch> {
  const three = o.countries.map((c) => TO_CC3[c]).filter(Boolean);
  const out: FoundBatch = { finds: [], entries: 0, without_company: 0, persons: 0, more: false };
  if (three.length === 0) return out;
  const query = `(main-classification-proc IN (${CPV.join(' ')})) AND notice-type IN (${AWARDS.join(' ')}) AND winner-country IN (${three.join(' ')}) AND publication-date >= ${o.from.replaceAll('-', '')} SORT BY publication-date DESC`;
  for (let p = 1; p <= PAGES; p++) {
    const notices = await page(fetchImpl, { query, page: p, limit: PAGE, scope: 'ACTIVE', paginationMode: 'PAGE_NUMBER', fields: FIELDS });
    for (const n of notices) {
      const r = readAward(n);
      out.entries++;
      out.persons += r.persons;
      if (r.winners === 0) out.without_company++;
      // The search finds a country among all bidders; the winner can sit elsewhere.
      out.finds.push(...r.finds.filter((f) => o.countries.includes(f.country)));
    }
    if (notices.length < PAGE) return out;
  }
  out.more = true;
  return out;
}
