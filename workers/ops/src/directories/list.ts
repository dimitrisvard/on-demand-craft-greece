// The curated list of supplier directories (roadmap WP 6.3): directories.json, read and checked by a person or in a work
// session, never by a model at run time. A directory that is not in the file is never proposed.
//
// Fields of an entry
//   countries            ISO codes whose buyers use it, or ["*"] for an international one: it is proposed once, as soon as
//                        any country is chosen, never once per country (most allow one profile per company)
//   language             of the listing text, and of the page of our website the listing leads to
//   register_page_read   false: the registration page did not answer to our reader; cost and rules come from the other
//                        pages named in checked.pages
//   cost                 free | free_basic (a free entry, more is paid) | ask (the pages name no price) | paid
//   foreign              whether a Greek company is accepted, as far as the pages say
//   min_chars, max_chars of the description, where the pages name them
//   website              shown | not_in_free (the free entry has no link to our website)
//   parameters           whether the address of our website may carry utm parameters: allowed | forbidden | unknown
//   rules_note           what the pages say about repeated or automated entries, and what to look out for
//   checked              the day the pages were read, and which

import type { Lang } from '../../../../middleware/types';
import data from './directories.json';

export type DirectoryCost = 'free' | 'free_basic' | 'ask' | 'paid';

export interface Directory {
  id: string;
  name: string;
  countries: string[];
  language: Lang;
  register_url: string;
  register_page_read: boolean;
  cost: DirectoryCost;
  cost_note: string;
  foreign: 'yes' | 'unclear';
  foreign_note: string;
  min_chars: number | null;
  max_chars: number | null;
  website: 'shown' | 'not_in_free';
  parameters: 'allowed' | 'forbidden' | 'unknown';
  rules_note: string;
  covers: string;
  checked: { date: string; pages: string[] };
}

export const DIRECTORIES = data.directories as Directory[];

const INTERNATIONAL = '*';

/** What the row and the card call the country. */
export const countryOf = (d: Directory): string => (d.countries.includes(INTERNATIONAL) ? 'International' : d.countries.join(', '));

export interface PickOptions {
  countries: readonly string[];
  /** Ids that have a row already, whatever became of it. */
  known: ReadonlySet<string>;
  limit: number;
  paid: boolean;
}

/** Pure: the next directories, in turn one per country in the order of the setting, each in the order of the file. */
export function nextDirectories(o: PickOptions, list: readonly Directory[] = DIRECTORIES): Directory[] {
  const open = list.filter((d) => !o.known.has(d.id) && (o.paid || d.cost !== 'paid'));
  const picked: Directory[] = [];
  let found = true;
  while (found && picked.length < o.limit) {
    found = false;
    for (const country of o.countries) {
      if (picked.length >= o.limit) break;
      const next = open.find((d) => !picked.includes(d) && (d.countries.includes(country) || d.countries.includes(INTERNATIONAL)));
      if (next) {
        picked.push(next);
        found = true;
      }
    }
  }
  return picked;
}

/** The page of our website in the directory's language, with the campaign values that WP 1.1 stores with a request. */
export function siteAddress(origin: string, d: Pick<Directory, 'id' | 'language' | 'parameters'>): string {
  const page = `${origin.replace(/\/+$/, '')}/${d.language}`;
  return d.parameters === 'forbidden' ? page : `${page}?${new URLSearchParams({ utm_source: d.id, utm_medium: 'directory', utm_campaign: 'listing' })}`;
}
