// Files from the Fusion add-in on their way to the quote form (roadmap WP 10.6), server side. The site Worker
// (workers/site/src/api/addin-handover.ts) has checked size, name and kind of the files and stores and streams them;
// this module owns limits, token and deletion.
//
//   beginHandover(...)   claims one upload (rpc addin_handover_begin) and names the places for the files
//   storedHandover(...)  the files are stored: the token works from now on; or they are not: the claim is given back
//   openHandover(...)    token and key of the tab: the files, for the first tab that asks (rpc addin_handover_open)
//   cleanHandovers(...)  deletes files after one day, or once a request has its own copy (10-minute dispatcher)
//
// Rules
//   - Token (32 random bytes) and key are never stored, only their hashes. Object names are random, have nothing to do with
//     the token and carry nothing of the file name.
//   - The limits fail closed: a value of the flag that is missing or no number is the default below, never "no limit".
//     Together they bound the storage: 200 uploads of at most 20 MB for one day are 4 GB.
//   - cleanHandovers runs with the flag off as well, so nothing stays behind.

import type { HandoverFile, HandoverKind } from '../../../shared/src/business/addin-handover';
import type { HandoverRefusal } from '../../../shared/src/data/rpc/addin-handover';
import { sha256Hex } from '../../../shared/src/sha256';
import type { Db } from '../db/postgrest';
import { newToken } from '../drawing-check/index';

export const HANDOVER_FLAG = 'site.addin_handover' as const;
export const HANDOVER_PREFIX = 'addin-handover/';
export const DEFAULT_IP_DAY = 20;
export const DEFAULT_DAY = 200;
const CLEAN_ROUNDS = 10;

export type StoredFile = HandoverFile & { kind: HandoverKind; object: string };

const amount = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);

export const handoverLimits = (value: Readonly<Record<string, unknown>>): { ip_day: number; day: number } => ({
  ip_day: amount(value.max_uploads_per_ip_day, DEFAULT_IP_DAY),
  day: amount(value.max_uploads_per_day, DEFAULT_DAY),
});

export async function beginHandover(
  db: Db,
  limits: { ip_day: number; day: number },
  i: { ipKey: string; files: ReadonlyArray<HandoverFile & { kind: HandoverKind }> },
): Promise<{ ok: true; token: string; objects: string[] } | { ok: false; reason: HandoverRefusal }> {
  const token = newToken();
  const folder = `${HANDOVER_PREFIX}${crypto.randomUUID()}/`;
  const files: StoredFile[] = i.files.map((f) => ({ name: f.name, kind: f.kind, size: f.size, object: `${folder}${crypto.randomUUID()}.${f.kind}` }));
  const r = await db.rpc<{ ok?: unknown; reason?: HandoverRefusal }>('addin_handover_begin', { p_token_sha256: await sha256Hex(token), p_files: files, p_ip_key: i.ipKey, p_limits: limits });
  if (r?.ok === true) return { ok: true, token, objects: files.map((f) => f.object) };
  if (!r?.reason) throw new Error('addin_handover_begin: unexpected answer');
  return { ok: false, reason: r.reason };
}

/** False when there is no such upload waiting. */
export async function storedHandover(db: Db, token: string, stored: boolean, now: Date): Promise<boolean> {
  const rows = await db.update('addin_handovers', stored ? { status: 'ready' } : { status: 'failed', delete_at: now.toISOString() }, {
    filters: [['token_sha256', 'eq', await sha256Hex(token)], ['status', 'eq', 'uploading']],
    returning: 'id',
  });
  return rows.length > 0;
}

export async function openHandover(db: Db, token: string, key: string): Promise<StoredFile[] | null> {
  const r = await db.rpc<{ files: StoredFile[] } | null>('addin_handover_open', { p_token_sha256: await sha256Hex(token), p_visit_sha256: await sha256Hex(key) });
  return r?.files ?? null;
}

/** Deletes files that are due and rows after one day; returns the number of rows. */
export async function cleanHandovers(db: Db, bucket: Pick<R2Bucket, 'delete'> | undefined, now: Date): Promise<number> {
  let deleted = 0;
  let done: string[] = [];
  for (let i = 0; i < CLEAN_ROUNDS; i++) {
    const r = await db.rpc<{ due: Array<{ id: string; objects: string[] }>; deleted: number }>('addin_handover_cleanup', { p_now: now.toISOString(), p_done: done });
    deleted += r.deleted;
    if (r.due.length === 0) return deleted;
    if (!bucket) throw new Error('add-in files: no file storage');
    await bucket.delete(r.due.flatMap((d) => d.objects));
    done = r.due.map((d) => d.id);
  }
  return deleted;
}
