// What the purchase terms leave behind (roadmap WP 8.2): answers of the EU register after 30 days, files no order uses after
// 7 days (rpc purchase_cleanup). The object goes first, then its row, so a file without a row cannot remain.

import type { Db } from '../db/postgrest';

const ROUNDS = 10;

/** Returns the number of deleted files. */
export async function cleanPurchases(db: Db, bucket: Pick<R2Bucket, 'delete'> | undefined, now: Date): Promise<number> {
  let deleted = 0;
  let gone: string[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    const r = await db.rpc<{ files: string[]; files_deleted: number }>('purchase_cleanup', { p_now: now.toISOString(), p_files: gone });
    deleted += r.files_deleted;
    if (r.files.length === 0) return deleted;
    if (!bucket) throw new Error('purchase terms: no file storage');
    await bucket.delete(r.files);
    gone = r.files;
  }
  return deleted;
}
