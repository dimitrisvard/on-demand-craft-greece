// Rows of the table drafts (roadmap WP 1.2). Every change of a stored draft is conditional on its status (and, for the
// text, its version), so two writers never both win.

import type { DraftDetail } from '../agents/cards/draft';
import { OPEN_DRAFT_STATUSES, type DraftStatus } from '../../../shared/src/business/drafts';
import type { Db, Filter } from '../db/postgrest';

export interface DraftVersion {
  v: number;
  subject: string | null;
  body: string;
  /** The producer's name, or 'user:<uuid>'. */
  by: string;
  at: string;
}

export interface DraftRow {
  id: string;
  /** A DraftChannel of the build that wrote the row. */
  channel: string;
  source: string;
  dedupe_key: string;
  status: DraftStatus;
  title: string;
  /** Subject line of an e-mail. */
  subject: string | null;
  body: string;
  version: number;
  versions: DraftVersion[];
  language: string | null;
  target: string | null;
  target_url: string | null;
  details: DraftDetail[];
  meta: Record<string, unknown>;
  subject_type: string | null;
  subject_id: string | null;
  agent_run_id: string | null;
  expires_at: string;
  decided_by: string | null;
  decided_at: string | null;
  send_started_at: string | null;
  sent_ref: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export type DraftPatch = Partial<Omit<DraftRow, 'id' | 'channel' | 'source' | 'dedupe_key' | 'created_at' | 'updated_at'>>;

async function one(db: Db, filters: Filter[]): Promise<DraftRow | null> {
  return (await db.select<DraftRow & Record<string, unknown>>('drafts', { filters, limit: 1 }))[0] ?? null;
}

export const getDraft = (db: Db, id: string): Promise<DraftRow | null> => one(db, [['id', 'eq', id]]);
export const draftByKey = (db: Db, channel: string, key: string): Promise<DraftRow | null> => one(db, [['channel', 'eq', channel], ['dedupe_key', 'eq', key]]);

/** Writes only while the draft is in one of the statuses (default: open) and `also` holds; true when it was written. */
export async function patchDraft(db: Db, id: string, patch: DraftPatch, statuses: readonly DraftStatus[] = OPEN_DRAFT_STATUSES, also: readonly Filter[] = []): Promise<boolean> {
  const rows = await db.update('drafts', patch as Record<string, unknown>, { filters: [['id', 'eq', id], ['status', 'in', [...statuses]], ...also], returning: 'id' });
  return rows.length > 0;
}
