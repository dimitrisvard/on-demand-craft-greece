// The sources of the radar (roadmap WP 10.2; WP 10.3 adds two). One entry here, one with the same key in
// shared/src/business/radar.ts (words of the page), and the key in the setting `sources` of agent.lead_radar.
//
// What a source gives
//   find     the companies since a day, cleaned: no person, no address, no company number (types below)
//   reason   why to write now, one English line for the card and the page, built from fields
//   sentence the same for the mail: a sentence of the catalogue in 14 languages (group outreach) with its variables, or null.
//            Only words from official lists or cleaned names go in; free text of a notice never does.
// Everything else (filters, look-ups, five a week, shortlist, limits) is the same for every source.

import type { RadarSourceKey } from '../../../shared/src/business/radar';
import type { CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import type { Size } from './rules';
import type { RadarRow } from './store';
import { findAwards } from './ted-awards';
import { awardReason, awardSentence } from './text';

export interface Find {
  source_ref: string;
  source_url: string;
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
}

export interface RadarSource {
  find(fetchImpl: typeof fetch, o: { countries: readonly string[]; from: string }): Promise<FoundBatch>;
  reason(row: RadarRow): string;
  sentence(row: RadarRow, language: CustomerLanguage): string | null;
}

export const SOURCES: Readonly<Record<RadarSourceKey, RadarSource>> = {
  ted_awards: { find: findAwards, reason: awardReason, sentence: awardSentence },
};
