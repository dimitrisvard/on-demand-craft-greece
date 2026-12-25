// Source fairs (roadmap WP 10.3): exhibitors of a trade fair, from the list the owner imports on the page Radar. The website
// of a fair is never read.
//
//   createFair()        a fair with name, place and dates; the same name and first day again is the same fair
//   importExhibitors()  one part of its list into radar_companies, with counts of what happened to it
//
// Rules
//   - Entries come from a browser: every value is cleaned here again (clean.ts, plainValue). No markup, link, address or
//     first sign of a formula is stored.
//   - A name ends before a contact person, a telephone number or a street (exhibitorName), here as in the browser.
//   - A name that can be a person's is not stored (rules.ts): the page shows it and asks. A company it is with its legal form,
//     its own website, a country behind it ("Fanuc Italia"), or when the owner says so. A category alone says nothing: a sole
//     trader has one too.
//   - One company once a fair: the key is the name without its legal form, and the table refuses a second one. A second
//     list fills what the first left open (website, category) and corrects the country when it names one. Rows that were
//     picked, or left out for another reason than the missing website, stay as they are.
//   - is_builder is set for every country, from words and from company data that is there already: it is the owner's list for
//     his visits too. Nothing is looked up for it.
//   - Who is a competitor and which country counts: fair-rules.ts.

import { exhibitorName, FAIR_LIMITS, fairProblem, plainValue, UNKNOWN_COUNTRY, withoutContact, type ExhibitorEntry, type FairInput, type FairsAnswer } from '../../../shared/src/business/fairs';
import type { Db, Row } from '../db/postgrest';
import { cleanText, companyKey, companyName, placeName } from './clean';
import { readAll } from '../digest/collect';
import type { Profile } from '../outreach/candidates';
import { builderSign, COUNTRY_AT_END, exhibitorCountry, exhibitorText, isCompetitor } from './fair-rules';
import { canBePerson, ownDomain } from './rules';
import type { Find } from './sources';
import { importFinds, RADAR_TABLE, type RadarRow } from './store';

export const FAIRS_TABLE = 'radar_fairs';

export interface FairRow extends Row {
  id: string;
  name: string;
  place: string;
  country: string;
  starts_on: string;
  ends_on: string;
}

export async function createFair(db: Db, f: FairInput, now: Date): Promise<string | null> {
  if (fairProblem(f, now.toISOString().slice(0, 10)) !== null) return null;
  const name = cleanText(plainValue(f.name), FAIR_LIMITS.name);
  const place = placeName(plainValue(f.place));
  if (!name || !place) return null;
  await db.insert(FAIRS_TABLE, { name, place, country: f.country, starts_on: f.starts_on, ends_on: f.ends_on, created_at: now.toISOString() }, { onConflict: ['name', 'starts_on'], ignoreDuplicates: true });
  const [row] = await db.select<FairRow>(FAIRS_TABLE, { columns: 'id', filters: [['name', 'eq', name], ['starts_on', 'eq', f.starts_on]], limit: 1 });
  return row?.id ?? null;
}

export async function importExhibitors(db: Db, o: { fair_id: string; country: string; entries: readonly ExhibitorEntry[] }, now: Date): Promise<Omit<FairsAnswer, 'v' | 'ok' | 'fair_id'> | null> {
  const [fair] = await db.select<FairRow>(FAIRS_TABLE, { filters: [['id', 'eq', o.fair_id]], limit: 1 });
  if (!fair) return null;
  const existing = new Map((await readAll<RadarRow>(db, RADAR_TABLE, '*', [['source', 'eq', 'fairs'], ['source_ref', 'eq', fair.id]])).map((r) => [r.company_key, r]));
  const profiles = new Map((await readAll<Profile>(db, 'company_profiles', 'id,domain,status,industry,expires_at', [])).filter((p) => Date.parse(p.expires_at) > now.getTime()).map((p) => [p.domain, p]));
  interface Company { at: number; name: string; country?: string; website?: string; category: string | null; confirmed: boolean }
  const companies = new Map<string, Company>();
  let unusable = 0;
  let twice = 0;
  o.entries.forEach((e, at) => {
    const name = companyName(exhibitorName(plainValue(e.name)));
    if (!name) {
      unusable++;
      return;
    }
    const category = e.category ? cleanText(withoutContact(plainValue(e.category)), 160) : null;
    const same = companies.get(companyKey(name));
    if (!same) {
      companies.set(companyKey(name), { at, name, country: e.country, website: e.website, category, confirmed: e.company === true });
      return;
    }
    twice++;
    same.country ??= e.country;
    same.website ??= e.website;
    same.category ??= category;
    same.confirmed ||= e.company === true;
  });
  const persons: number[] = [];
  const finds: Find[] = [];
  for (const [key, c] of companies) {
    const old = existing.get(key);
    const name = old?.company_name ?? c.name;
    const domain = old?.domain ?? ownDomain(c.website, null, name);
    if (!old && !c.confirmed && !domain && !COUNTRY_AT_END.test(name) && canBePerson(name, null)) {
      persons.push(c.at);
      continue;
    }
    const title = old?.title ?? c.category;
    const listed = exhibitorCountry(c.country, domain, o.country);
    const country = !old || (listed !== UNKNOWN_COUNTRY && (c.country || old.country === UNKNOWN_COUNTRY)) ? listed : old.country;
    const competitor = isCompetitor(exhibitorText(name, title));
    const is_builder = competitor ? false : builderSign({ company_name: name, title }, (domain && profiles.get(domain)?.industry) || null);
    finds.push({
      source_ref: fair.id, source_url: null, company_name: name, company_key: key, country, domain, website: domain ? `https://${domain}/` : null,
      what: {}, title, place: fair.place, event_on: fair.starts_on, published_on: null, value_amount: null, value_currency: null, size: null,
      problem: competitor ? 'competitor' : is_builder === false ? 'not_builder' : null, kind: 'company', event_name: fair.name, is_builder,
    });
  }
  const { added, completed, competitors } = await importFinds(db, 'fairs', finds, now, existing);
  return { added, completed, duplicates: twice + finds.length - added - completed, persons, unusable, competitors };
}
