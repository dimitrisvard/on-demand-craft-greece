// The sources of the radar (roadmap WP 10.2, 10.3 and 10.8). One entry here, one with the same key in
// shared/src/business/radar.ts (words of the page), and the key in the setting `sources` of agent.lead_radar.
//
// What a source gives
//   find     the companies since a day, cleaned: no person, no address, no company number (types below)
//   reason   why to write now, one English line for the card and the page, built from fields
//   sentence the same for the mail: a sentence of the catalogue in 14 languages (group outreach) with its variables, or null.
//            Only words from official lists or cleaned names go in; free text of a notice never does.
// and only where it needs them
//   prepare  a first part of the reading, in a Workflow step of its own. What it returns (JSON) is kept in our own table until
//            find gets it as `prepared` (staging.ts): the step result holds counts and no name
//   paid     prepare costs money: when its result cannot be kept, it is not repeated in the same run
//   window   when a company may be proposed; without it: from the first day, for 30 days
//   lasting  the company itself is the reason and no occasion: it is not too old after 30 days, and one that stood on the
//            shortlist for 30 days without a draft goes back among the found ones
//   keep     whether a company with these facts belongs to the source, asked before it is picked
// Everything else (filters, look-ups, five a week, shortlist, limits) is the same for every source.

import type { RadarSourceKey } from '../../../shared/src/business/radar';
import type { CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import type { Size } from './rules';
import type { RadarRow } from './store';
import { findGrants, prepareGrants } from './cordis';
import { foundDesignOffices, officeReason, searchDesignOffices } from './design-offices';
import type { SearchCompanies } from '../enrichment/search';
import { fairWindow, isBuilder } from './fair-rules';
import { findAwards } from './ted-awards';
import { awardReason, awardSentence, fairReason, fairSentence, grantReason, grantSentence } from './text';

export interface Find {
  source_ref: string;
  source_url: string | null;
  company_name: string;
  company_key: string;
  /** Two letters. */
  country: string;
  domain: string | null;
  website: string | null;
  /** What it is about, in the words of an official list. */
  what: Partial<Record<CustomerLanguage, string>>;
  /** Free text of the notice, cleaned; for the page only. */
  title: string | null;
  place: string | null;
  event_on: string | null;
  published_on: string | null;
  value_amount: number | null;
  value_currency: string | null;
  size: Size | null;
  /** A reason of the source to leave the company out (code of shared/src/business/radar.ts). */
  problem: string | null;
  /** Default 'company'. A university has its own rules for size and mail. */
  kind?: 'company' | 'university';
  /** Name of the project or fair, cleaned; it stands in the mail. */
  event_name?: string | null;
  /** Fairs: builds machines or equipment; null when nobody knows. */
  is_builder?: boolean | null;
  /** The source has judged the name itself: the common rule for traders and branches is not asked. */
  name_checked?: boolean;
}

export interface SourceInput {
  countries: readonly string[];
  /** First day to look at. */
  from: string;
  now: Date;
  /** `file` of the last run that worked. */
  seen: string | null;
  prepared?: unknown;
  /** Company sizes of agent.outreach. */
  employees?: { min: number; max: number };
  /** The search of the company data service, with its switch, caps and pause (design_offices). */
  search?: SearchCompanies;
  /** Companies of this source in these countries that wait to be picked. */
  waiting?: () => Promise<number>;
}

export interface FoundBatch {
  finds: Find[];
  /** Notices or entries read. */
  entries: number;
  without_company: number;
  /** Names of persons: dropped, only counted. */
  persons: number;
  /** There was more than one run reads. */
  more: boolean;
  /** What was read, for a source that comes as a whole file; the next run gets it as `seen`. */
  file?: string;
  /** That file was read before: nothing to do. */
  unchanged?: boolean;
  /** Why the source did not ask (no_key, off, capped, enough_waiting, …). The run says so; it is no failure. */
  state?: string;
}

export interface RadarSource {
  prepare?(fetchImpl: typeof fetch, o: SourceInput): Promise<unknown>;
  find(fetchImpl: typeof fetch, o: SourceInput): Promise<FoundBatch>;
  window?(row: Pick<RadarRow, 'event_on'>, now: Date): 'early' | 'open' | 'late';
  paid?: true;
  lasting?: true;
  keep?(row: Pick<RadarRow, 'company_name' | 'title'>, industry: string | null): boolean;
  reason(row: RadarRow): string;
  sentence(row: RadarRow, language: CustomerLanguage): string | null;
}

export const SOURCES: Readonly<Record<RadarSourceKey, RadarSource>> = {
  ted_awards: { find: findAwards, reason: awardReason, sentence: awardSentence },
  grants: { prepare: prepareGrants, find: findGrants, reason: grantReason, sentence: grantSentence },
  // Nothing is fetched: the owner imports the list of exhibitors on the page (fairs.ts).
  fairs: { find: async () => ({ finds: [], entries: 0, without_company: 0, persons: 0, more: false }), reason: fairReason, sentence: fairSentence, window: fairWindow, keep: isBuilder },
  // No sentence for the mail: an industry of a data service is no occasion, and the office need not hear where it stands.
  design_offices: { prepare: searchDesignOffices, paid: true, find: foundDesignOffices, lasting: true, reason: officeReason, sentence: () => null },
};
