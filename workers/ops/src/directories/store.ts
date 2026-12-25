// Rows of the table directory_listings (roadmap WP 6.3): one per directory of the list, for ever, so none is proposed twice.
//
//   settleListings()   brings what the owner decided on the card (table drafts) into the rows
//   listListings()     the rows for the dashboard, GET /api/agent/directories
//   markListing()      what the owner says afterwards: submitted, declined, or listed with the address of the entry
//
// Rules
//   - status: proposed -> submitted | declined | expired (the card closed without an answer) -> listed. Only a person
//     sets submitted, declined and listed. While the card is open, only the card decides (markListing answers 'open_card').
//   - listing_url is typed by a person. It is an https address on a public host (never our own), and the only address the
//     link check opens.

import { scrapeTargetAllowed } from '../../../shared/src/auth/scrape-rules';
import type { DirectoryListing, DirectoryListings, DirectoryStatus } from '../../../shared/src/agent-api';
import type { Db } from '../db/postgrest';
import type { DraftRow } from '../drafts/store';
import { DIRECTORIES } from './list';

export const TABLE = 'directory_listings';
/** The list has a dozen entries; a technical limit of the reads. */
const ROWS_MAX = 500;

export interface ListingRow {
  id: string;
  tenant_id: string;
  /** Id in directories.json. */
  directory: string;
  country: string;
  language: string;
  /** The registration page. */
  url: string;
  /** The address of our website for the entry. */
  site_url: string;
  status: DirectoryStatus;
  listing_text: string;
  draft_id: string | null;
  submitted_at: string | null;
  listing_url: string | null;
  link_state: string | null;
  link_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function allListings(db: Db): Promise<ListingRow[]> {
  return db.select<ListingRow & Record<string, unknown>>(TABLE, { order: [{ column: 'created_at', ascending: false }], limit: ROWS_MAX });
}

/** The rows after the decisions on their cards; the text is the one the owner approved. */
export async function settleListings(db: Db, now: Date): Promise<ListingRow[]> {
  const rows = await allListings(db);
  const waiting = rows.filter((r) => r.status === 'proposed' && r.draft_id);
  if (waiting.length === 0) return rows;
  const drafts = new Map((await db.select<Pick<DraftRow, 'id' | 'status' | 'body' | 'finished_at'> & Record<string, unknown>>('drafts', {
    columns: 'id,status,body,finished_at', filters: [['id', 'in', waiting.map((r) => r.draft_id as string)]], limit: ROWS_MAX,
  })).map((d) => [d.id, d]));
  for (const row of waiting) {
    const draft = drafts.get(row.draft_id as string);
    if (draft && (draft.status === 'pending' || draft.status === 'approved')) continue;
    const patch: Partial<ListingRow> = draft?.status === 'posted_by_owner'
      ? { status: 'submitted', submitted_at: draft.finished_at ?? now.toISOString() }
      : { status: draft?.status === 'rejected' ? 'declined' : 'expired' };
    if (draft) patch.listing_text = draft.body;
    await db.update(TABLE, patch, { filters: [['id', 'eq', row.id], ['status', 'eq', 'proposed']] });
    Object.assign(row, patch);
  }
  return rows;
}

const nameOf = (id: string): string => DIRECTORIES.find((d) => d.id === id)?.name ?? id;

export async function listListings(db: Db, now: Date): Promise<DirectoryListings> {
  const listings = (await settleListings(db, now)).map((r): DirectoryListing => ({
    id: r.id, name: nameOf(r.directory), country: r.country, language: r.language, status: r.status, url: r.url, site_url: r.site_url, text: r.listing_text,
    submitted_at: r.submitted_at, listing_url: r.listing_url, link_state: r.link_state, link_checked_at: r.link_checked_at, created_at: r.created_at,
  }));
  return { v: 1, ok: true, listings };
}

/** The address as it is stored, or null when it is not one the link check may open. */
export function listingUrl(value: unknown, siteOrigin: string): string | null {
  if (typeof value !== 'string' || value.length > 500 || !scrapeTargetAllowed(value, { siteOrigin })) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  url.hash = '';
  return url.href;
}

export type MarkResult = 'marked' | 'not_found' | 'open_card' | 'bad_url';

export async function markListing(db: Db, siteOrigin: string, m: { listing_id: string; status: 'submitted' | 'declined' | 'listed'; listing_url?: string }, now: Date): Promise<MarkResult> {
  const row = (await settleListings(db, now)).find((r) => r.id === m.listing_id);
  if (!row) return 'not_found';
  if (row.status === 'proposed') return 'open_card';
  const patch: Partial<ListingRow> = { status: m.status };
  if (m.status === 'listed') {
    const url = listingUrl(m.listing_url, siteOrigin);
    if (!url) return 'bad_url';
    if (url !== row.listing_url) Object.assign(patch, { listing_url: url, link_state: null, link_checked_at: null });
  }
  if (m.status === 'submitted' && !row.submitted_at) patch.submitted_at = now.toISOString();
  await db.update(TABLE, patch, { filters: [['id', 'eq', row.id]] });
  return 'marked';
}
