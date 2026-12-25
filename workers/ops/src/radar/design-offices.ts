// The radar source design_offices (roadmap WP 10.8): engineering and design offices in the countries of agent.outreach, from
// the industry filter of the company data service (enrichment/search.ts). They design parts and somebody has to make them.
//
// Rules
//   - At most SEARCHES pages a run, each one credit, within the caps of agent.enrichment. A run takes the countries in turn and goes on where
//     the last one stopped: `file` holds what was asked for (industry, countries, sizes), the number of the next page, how many
//     pages in a row were empty, and the first day of the next round.
//   - No search while ENOUGH offices of an earlier one still wait for their look-up: a run finds up to 75 and picks five.
//   - When every page was read, the next round starts ROUND_DAYS later: the same list again would bring nobody new. Another
//     country, size or industry starts at once.
//   - The search is a step of its own (`prepare`), and the cleaned offices wait in our own table (staging.ts): when importing
//     them fails, only the import is repeated, not the paid search. The result of the step holds counts and the next page.
//   - An office stays an office: it waits as long as it takes (`lasting` in sources.ts).
//   - Without a key, or while the look-up is off, paused or used up: no company, and the run says why (`state`). That is no fault.
//   - Name and website only. No person: a name that can be a person's is dropped and counted (rules.ts).
//   - "Consult", "conseil" and "services" stand in the names of offices, so they do not make a trader here. An office that also
//     makes parts for others is a competitor.
//   - Everything after that is as for every source: filters, headcount, five a week, shortlist, one daily limit of drafts.

import { isCompetitor } from './fair-rules';
import { companyKey, companyName } from './clean';
import { canBePerson, nameProblem, ownDomain } from './rules';
import type { Find, FoundBatch, SourceInput } from './sources';
import type { RadarRow } from './store';

/** Name of the industry at the provider. */
export const OFFICE_INDUSTRIES = ['mechanical or industrial engineering'] as const;
export const SEARCHES = 3;
export const PER_PAGE = 25;
/** As many as one run can look up (LOOKUPS in workflows/lead-radar.ts). */
export const ENOUGH = 15;
export const ROUND_DAYS = 90;
const DAY_MS = 86_400_000;
const PAGE_MAX = 500;

/** Words that make a name an office and no person or trader. */
const OFFICE_WORD = /(?<!\p{L})(?:bureaux?\s+d['’]?\s?[eé]tudes?|design|engineers|consult(?:ing|ants?|ancy|eurs?)?|conseils?|services?|konstruktion\p{L}*|konstruktör\p{L}*|suunnittelu\p{L}*|insinööri\p{L}*|\p{L}*(?:suunnittelu|konsult\p{L}*)|ing[eé]nieurs?)(?!\p{L})/giu;

/** The paid part, for the step before the import. */
export async function searchDesignOffices(_fetch: typeof fetch, o: SourceInput): Promise<FoundBatch> {
  const batch: FoundBatch & { finds: Find[] } = { finds: [], entries: 0, without_company: 0, persons: 0, more: false };
  const { search, employees, waiting } = o;
  if (!search || !employees || !waiting || o.countries.length === 0) return { ...batch, state: 'off' };
  const countries = [...o.countries].sort();
  const what = `${OFFICE_INDUSTRIES.join(',')} ${countries.join(',')} ${employees.min}-${employees.max}`;
  const [seenWhat, at, empty, rest] = (o.seen ?? '').split('|');
  let next = seenWhat === what && /^\d{1,6}$/.test(at ?? '') ? Number(at) : 0;
  let nothing = next > 0 && /^\d{1,3}$/.test(empty ?? '') ? Number(empty) : 0;
  const today = o.now.toISOString().slice(0, 10);
  let again = seenWhat === what && /^\d{4}-\d{2}-\d{2}$/.test(rest ?? '') && rest > today ? rest : '';
  const file = () => `${what}|${next}|${nothing}|${again}`;
  if (again) return { ...batch, state: 'round_done', file: file() };
  // Before the first search: an error here costs nothing.
  if ((await waiting()) >= ENOUGH) return { ...batch, more: true, state: 'enough_waiting', file: file() };
  const known = new Set<string>();
  for (let i = 0; i < SEARCHES; i++) {
    const country = countries[next % countries.length];
    const { state, companies } = await search({ country, industries: OFFICE_INDUSTRIES, employees, page: Math.floor(next / countries.length) + 1, per_page: PER_PAGE });
    if (state !== 'ok') {
      batch.state = state;
      break;
    }
    next++;
    nothing = companies.length === 0 ? nothing + 1 : 0;
    for (const c of companies) {
      batch.entries++;
      const name = companyName(c.name);
      if (!name) {
        batch.without_company++;
        continue;
      }
      if (name.search(OFFICE_WORD) < 0 && canBePerson(name, null)) {
        batch.persons++;
        continue;
      }
      const domain = ownDomain(c.website, null, name);
      const key = companyKey(name);
      if (known.has(`${country} ${key}`)) continue;
      known.add(`${country} ${key}`);
      batch.finds.push({
        // One entry per office, however often a page names it.
        source_ref: domain ?? `${country}:${key}`.slice(0, 120), source_url: null, company_name: name, company_key: key, country, domain, website: domain ? `https://${domain}/` : null,
        what: {}, title: null, place: null, event_on: null, published_on: null, value_amount: null, value_currency: null, size: null,
        problem: isCompetitor(name) ? 'competitor' : nameProblem(name.replace(OFFICE_WORD, ' ').trim()), name_checked: true,
      });
    }
    if (nothing >= countries.length || next >= PAGE_MAX * countries.length) {
      // Every page was read.
      next = 0;
      nothing = 0;
      again = new Date(o.now.getTime() + ROUND_DAYS * DAY_MS).toISOString().slice(0, 10);
      break;
    }
  }
  return { ...batch, more: !again, file: file() };
}

export const foundDesignOffices = async (_fetch: typeof fetch, o: SourceInput): Promise<FoundBatch> => o.prepared as FoundBatch;

export const officeReason = (r: Pick<RadarRow, 'country'>): string => `engineering or design office in ${new Intl.DisplayNames(['en'], { type: 'region' }).of(r.country) ?? r.country}, by its industry`;
