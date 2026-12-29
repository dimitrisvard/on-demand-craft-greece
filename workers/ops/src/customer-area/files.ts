// Stored files of the customer area (roadmap WP 8.1): their hashes for the parts library, and the copies a reorder needs.
//
// Where a file is: the browser uploads to PRIVATE_FILES (rfq/<file_path>); files from before that move can be in
// STORAGE_FILES (rfq-files/<file_path>) or only in the old store, which this Worker cannot reach.
//
// Hashes
//   - rfq_files.sha256 is used when it is there (e-mail intake). Files of the web form have none: hashFiles() reads the
//     file once and writes rfq_file_hashes. There is no backfill over all files: the dispatcher takes HASH_FILES files a
//     tick while the flag is on, and opening the library takes the next files of that customer (functions/customer-area.ts).
//   - A file that is not in our storage or larger than HASH_FILE_BYTES is written down as such and not tried again. A read
//     that fails leaves nothing, so a later tick tries again.
//
// Copies
//   - A request can use only files under its own number or id, so a reorder gets copies, never references. The rows and
//     object names follow from the ids (uuid v5), so a repeated or parallel run copies nothing twice.
//   - Only files that lie under the earlier request (belongs). A file whose part is no longer in the request belongs to
//     no part. The earlier request must still belong to the account that asked.
//   - The first run follows the answer of the click; the dispatcher does what it left over. After COPY_GIVE_UP_MS the
//     files that still fail count as missing. So does every file that may not be copied: staff see how many are only
//     with the earlier request.
//   - A DXF our own nesting once stored beside a STEP file is not copied and not missing: it is no file of the customer,
//     and some of those are wrong (withoutOwnFlatPatterns). A copy keeps its source, by which a DXF that came by mail is known.
//   - When the request of a reorder is deleted, whoever did it, removeCopies() deletes its folder.
//   - Log lines carry ids and counts only.

import { UUID_RE } from '../../../shared/src/agent-api';
import { realParts } from '../../../shared/src/business/customer-area';
import { CUSTOMER_AREA_FLAG } from '../../../shared/src/business/customer-area';
import { withoutOwnFlatPatterns } from '../../../shared/src/business/request-facts';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { fpathMatches, type FpathRfq } from '../../../shared/src/storage/compat/buckets';
import { DEFAULT_TENANT_ID, readFlag } from '../agents/flags';
import type { DataPlaneEnv } from '../data-plane/env';
import type { Db, Filter, Row } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { rfqFileLocation, uuidV5 } from '../mail-in/safe-name';
import { Sha256 } from '../mail-in/sha256';

export const HASH_FILES = 10;
export const HASH_FILE_BYTES = 100 * 1024 * 1024;
/** Bytes read per run; the file that passes it is still finished. */
export const HASH_RUN_BYTES = 150 * 1024 * 1024;
export const COPIES_PER_TICK = 5;
/** The dispatcher leaves a fresh reorder to the run that follows the click. */
export const COPY_WAIT_MS = 2 * 60_000;
export const COPY_GIVE_UP_MS = 24 * 3_600_000;
export const REMOVALS_PER_TICK = 10;

export type FileEnv = Pick<OpsEnv, 'PRIVATE_FILES'> & Pick<DataPlaneEnv, 'STORAGE_FILES'>;

/** The stored object of an rfq_files.file_path, or null. */
export async function storedFile(env: FileEnv, path: string): Promise<R2ObjectBody | null> {
  return (await env.PRIVATE_FILES?.get(`rfq/${path}`)) ?? (await env.STORAGE_FILES?.get(`rfq-files/${path}`)) ?? null;
}

/** The path rule of the file downloads (storage/compat/buckets.ts): a number or id that two requests share names nobody's file. */
async function belongs(db: Db, path: string, rfq: FpathRfq): Promise<boolean> {
  if (!fpathMatches(path, rfq, [])) return false;
  const prefix = path.slice(0, path.indexOf('/'));
  const filters: Filter[] = [['rfq_number', 'ilike', prefix], ...(UUID_RE.test(prefix) ? [['id', 'eq', prefix.toLowerCase()] as const] : [])];
  const holders = (await Promise.all(filters.map((f) => db.select<FpathRfq & Row>('rfqs', { columns: 'id,rfq_number', filters: [f], limit: 20 })))).flat();
  return fpathMatches(path, rfq, holders);
}

async function sha256Of(body: ReadableStream<Uint8Array>): Promise<string> {
  // The runtime's own digest where there is one (Workers); the tests run without it.
  const Native = (crypto as unknown as { DigestStream?: new (algorithm: string) => WritableStream<Uint8Array> & { digest: Promise<ArrayBuffer> } }).DigestStream;
  if (Native) {
    const digest = new Native('SHA-256');
    await body.pipeTo(digest);
    return [...new Uint8Array(await digest.digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const h = new Sha256();
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return h.hex();
    h.update(value);
  }
}

/** Hashes stored files that have none, at most `limit`; `uid`: of one account. Answers how many are settled now. */
export async function hashFiles(env: FileEnv, db: Db, now: Date, o: { limit: number; uid?: string }): Promise<number> {
  if (!env.PRIVATE_FILES && !env.STORAGE_FILES) return 0;
  const rows = await db.rpc<Array<{ id: string; rfq_id: string; file_path: string; rfq_number: string | null }>>('part_files_unhashed', { p_limit: o.limit, p_user_id: o.uid ?? null });
  let settled = 0;
  let bytes = 0;
  for (const f of rows ?? []) {
    if (bytes >= HASH_RUN_BYTES) break;
    try {
      const own = await belongs(db, f.file_path, { id: f.rfq_id, rfq_number: f.rfq_number });
      const object = own ? await storedFile(env, f.file_path) : null;
      let row: { sha256: string | null; state: string };
      if (!object) row = { sha256: null, state: 'missing' };
      else if (object.size > HASH_FILE_BYTES) {
        await object.body.cancel().catch(() => undefined);
        row = { sha256: null, state: 'too_large' };
      } else {
        bytes += object.size;
        row = { sha256: await sha256Of(object.body), state: 'ok' };
      }
      await db.insert('rfq_file_hashes', { file_id: f.id, ...row, created_at: now.toISOString() }, { onConflict: ['file_id'], ignoreDuplicates: true });
      settled++;
    } catch (error) {
      console.error(formatLogLine(LOG_PREFIX, 'part file not hashed', { file_id: f.id }), describeError(error));
    }
  }
  return settled;
}

/** Dispatcher job; nothing is read while the flag is off. */
export async function sweepHashes(env: OpsEnv, db: Db, now: Date): Promise<number> {
  return (await readFlag(env, CUSTOMER_AREA_FLAG)).enabled ? hashFiles(env as FileEnv, db, now, { limit: HASH_FILES }) : 0;
}

/** Id of a copied part in the new request; the key is the old id, or the position of a part without one. */
export const reorderPartId = (reorderId: string, key: string | number): Promise<string> => uuidV5(reorderId, `part:${key}`);
export const partKey = (part: Record<string, unknown>, index: number): string | number => (typeof part.id === 'string' && part.id !== '' ? part.id : index);

/** A DXF that is copied is the customer's: the copy does not keep the type our own old patterns have. */
const DXF_TYPE = 'image/vnd.dxf';

interface ReorderRow extends Row { id: string; rfq_id: string | null; from_rfq_id: string | null; user_id: string; created_at: string }
interface SourceFile extends Row { id: string; file_name: string; file_path: string; file_type: string | null; file_size: number | null; content_type: string | null; part_id: string | null; sha256: string | null; tenant_id: string | null; source: string | null }

/** True when nothing is left to do. `last`: what fails now counts as missing. */
export async function copyReorderFiles(env: FileEnv, db: Db, reorderId: string, now: Date, last = false): Promise<boolean> {
  const [reorder] = await db.select<ReorderRow>('reorders', { columns: 'id,rfq_id,from_rfq_id,user_id,created_at', filters: [['id', 'eq', reorderId], ['files_state', 'eq', 'pending']], limit: 1 });
  // No request any more: removeCopies() has the rest.
  const target = reorder?.rfq_id;
  if (!reorder || !target) return true;
  const finish = async (missing: number): Promise<boolean> => {
    await db.update('reorders', { files_state: 'done', files_missing: missing }, { filters: [['id', 'eq', reorder.id], ['files_state', 'eq', 'pending']] });
    return true;
  };
  const [from] = reorder.from_rfq_id ? await db.select<Row>('rfqs', { columns: 'id,rfq_number,customer_id,parts_details', filters: [['id', 'eq', reorder.from_rfq_id]], limit: 1 }) : [];
  const [owner] = typeof from?.customer_id === 'string' ? await db.select<Row>('customers', { columns: 'user_id', filters: [['id', 'eq', from.customer_id]], limit: 1 }) : [];
  if (!from) return finish(0);
  const stored = await db.select<SourceFile>('rfq_files', { columns: 'id,file_name,file_path,file_type,file_size,content_type,part_id,sha256,tenant_id,source', filters: [['rfq_id', 'eq', String(from.id)]], order: [{ column: 'created_at', ascending: true }], limit: 200 });
  // Judged with the parts and part ids of the earlier request; the copies get the ids of the new one below.
  const files = withoutOwnFlatPatterns(stored, realParts(from.parts_details));
  if (!owner || owner.user_id !== reorder.user_id) return finish(files.length);

  const parts = new Map(await Promise.all(realParts(from.parts_details).map(async (p, i) => [String(partKey(p, i)), await reorderPartId(reorder.id, partKey(p, i))] as const)));
  const source = { id: String(from.id), rfq_number: typeof from.rfq_number === 'string' ? from.rfq_number : null };
  const known = files.length > 0 ? await db.select<{ file_id: string; sha256: string | null; state: string }>('rfq_file_hashes', { columns: 'file_id,sha256,state', filters: [['state', 'eq', 'ok'], ['file_id', 'in', files.map((f) => f.id).slice(0, 90)]], limit: 90 }) : [];
  let missing = 0;
  let failed = 0;
  for (const f of files) {
    try {
      if (!(await belongs(db, f.file_path, source))) {
        missing++;
        continue;
      }
      const id = await uuidV5(target, f.id);
      const { file_path, r2_key: objectName } = rfqFileLocation(target, id, f.file_name);
      if (!env.PRIVATE_FILES) throw new Error('no file storage');
      if (!(await env.PRIVATE_FILES.head(objectName))) {
        const object = await storedFile(env, f.file_path);
        if (!object) {
          missing++;
          continue;
        }
        await env.PRIVATE_FILES.put(objectName, object.body, { httpMetadata: { contentType: object.httpMetadata?.contentType ?? f.content_type ?? 'application/octet-stream' } });
      }
      // sha256 stays empty: (rfq_id, sha256) is unique, and one file can belong to two parts.
      await db.insert('rfq_files', {
        id, rfq_id: target, file_name: f.file_name, file_path, file_type: /\.dxf$/i.test(f.file_name) ? DXF_TYPE : f.file_type, file_size: f.file_size, content_type: f.content_type, source: f.source ?? 'web', r2_key: objectName,
        part_id: f.part_id === null ? null : (parts.get(f.part_id) ?? null), tenant_id: f.tenant_id ?? DEFAULT_TENANT_ID,
      }, { onConflict: ['id'], ignoreDuplicates: true });
      const sha256 = f.sha256 ?? known.find((k) => k.file_id === f.id)?.sha256;
      if (sha256) await db.insert('rfq_file_hashes', { file_id: id, sha256, state: 'ok', created_at: now.toISOString() }, { onConflict: ['file_id'], ignoreDuplicates: true });
    } catch (error) {
      failed++;
      console.error(formatLogLine(LOG_PREFIX, 'reorder file not copied', { reorder_id: reorder.id, file_id: f.id }), describeError(error));
    }
  }
  return failed === 0 || last ? finish(missing + failed) : false;
}

/** Dispatcher job: reorders whose files are not all copied. Not gated: the request exists, with the flag off, too. */
export async function finishCopies(env: OpsEnv, db: Db, now: Date): Promise<number> {
  const open = await db.select<ReorderRow>('reorders', {
    columns: 'id,rfq_id,from_rfq_id,user_id,created_at',
    filters: [['files_state', 'eq', 'pending'], ['created_at', 'lt', new Date(now.getTime() - COPY_WAIT_MS).toISOString()]],
    order: [{ column: 'created_at', ascending: true }], limit: COPIES_PER_TICK,
  });
  let done = 0;
  for (const r of open) if (await copyReorderFiles(env as FileEnv, db, r.id, now, Date.parse(r.created_at) < now.getTime() - COPY_GIVE_UP_MS)) done++;
  return done;
}

/** Dispatcher job: the copies of reorders whose request was deleted. The folder is named after the request, so nothing else is in it. */
export async function removeCopies(env: OpsEnv, db: Db, now: Date): Promise<number> {
  const bucket = env.PRIVATE_FILES;
  if (!bucket) return 0;
  const gone = await db.select<{ id: string; request_id: string }>('reorders', {
    columns: 'id,request_id',
    filters: [['rfq_id', 'is', null], ['files_state', 'in', ['pending', 'done']], ['created_at', 'lt', new Date(now.getTime() - COPY_WAIT_MS).toISOString()]],
    order: [{ column: 'created_at', ascending: true }], limit: REMOVALS_PER_TICK,
  });
  let removed = 0;
  for (const r of gone) {
    if (!UUID_RE.test(r.request_id)) continue;
    try {
      // From the start each time: what was listed is deleted.
      for (let more = true; more;) {
        const page = await bucket.list({ prefix: `rfq/${r.request_id}/`, limit: 1000 });
        if (page.objects.length > 0) await bucket.delete(page.objects.map((o) => o.key));
        more = page.truncated;
      }
      await db.update('reorders', { files_state: 'removed' }, { filters: [['id', 'eq', r.id]] });
      removed++;
    } catch (error) {
      console.error(formatLogLine(LOG_PREFIX, 'reorder copies not removed', { reorder_id: r.id }), describeError(error));
    }
  }
  return removed;
}
