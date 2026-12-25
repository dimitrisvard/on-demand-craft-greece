// Source fairs (roadmap WP 10.3): exhibitors of a trade fair, from the list the owner imports on the page Radar. The website
// of a fair is never read.
//
//   createFair()        a fair with name, place and dates; the same name and first day again is the same fair
//   importExhibitors()  one part of its list into radar_companies, with counts of what happened to it
//
// Rules
//   - Entries come from a browser: every value is cleaned here again (clean.ts, plainValue). No markup, link, address or
//     first sign of a formula is stored.
//   - A name that can be a person's is not stored, only counted (rules.ts). With its legal form it is a company.
//   - One company once a fair: the key is the name without its legal form, and the table refuses a second one.
//   - Who is a competitor and which country counts: fair-rules.ts.

import { FAIR_LIMITS, fairProblem, plainValue, type ExhibitorEntry, type FairInput, type FairsAnswer } from '../../../shared/src/business/fairs';
import type { Db, Row } from '../db/postgrest';
import { cleanText, companyKey, companyName, placeName } from './clean';
import { exhibitorCountry, isCompetitor } from './fair-rules';
import { canBePerson, ownDomain } from './rules';
import type { Find } from './sources';
import { importFinds } from './store';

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
  const finds = new Map<string, Find>();
  const persons = new Set<string>();
  let unusable = 0;
  let twice = 0;
  for (const e of o.entries) {
    const name = companyName(plainValue(e.name));
    if (!name) {
      unusable++;
      continue;
    }
    const key = companyKey(name);
    if (finds.has(key) || persons.has(key)) {
      twice++;
      continue;
    }
    if (canBePerson(name, null)) {
      persons.add(key);
      continue;
    }
    const domain = ownDomain(e.website, null, name);
    const category = e.category ? cleanText(plainValue(e.category), 160) : null;
    finds.set(key, {
      source_ref: fair.id, source_url: null, company_name: name, company_key: key, country: exhibitorCountry(e.country, domain, o.country), domain, website: domain ? `https://${domain}/` : null,
      what: {}, title: category, place: fair.place, event_on: fair.starts_on, published_on: null, value_amount: null, value_currency: null, size: null,
      problem: isCompetitor(`${name} ${category ?? ''}`) ? 'competitor' : null, kind: 'company', event_name: fair.name,
    });
  }
  const { added, competitors } = await importFinds(db, 'fairs', [...finds.values()], now);
  return { added, duplicates: twice + finds.size - added, persons: persons.size, unusable, competitors };
}
