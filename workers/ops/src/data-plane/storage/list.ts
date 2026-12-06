// Object listing (PHASE7_SPEC.md §4.10.3): POST /storage/v1/object/list/<bucket>
// `{prefix, limit (≤ 1,000), offset, sortBy: {column: name | created_at | updated_at, order}, search}`.
//
// The entries directly inside the folder `prefix`: sub-folders as `{name, id: null, …, metadata: null}`, objects
// with their metadata. `search` keeps names that contain it (ASCII case-insensitive). A caller the bucket's list
// rule refuses gets `[]`, as a listing filtered by row rules would be.

import { STORAGE_LIST_MAX } from '../../../../shared/src/data/constants';
import { listPrefix } from '../../../../shared/src/storage/compat/keys';
import { jsonResponse, objectId, objectMetadata, readJsonBody, type StorageCall } from './objects';

const DEFAULT_LIMIT = 100;
/** Pages of 1,000 keys read at most for one listing (a folder with more entries lists its first 10,000). */
const MAX_PAGES = 10;

type SortColumn = 'name' | 'created_at' | 'updated_at';

interface Entry { name: string; time: string | null; item: Record<string, unknown> }

function intOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

/** Code-point order of two names (UTF-8 binary order, as R2 lists keys). */
function compareNames(a: string, b: string): number {
  const ia = [...a];
  const ib = [...b];
  for (let i = 0; i < Math.min(ia.length, ib.length); i++) {
    const d = (ia[i].codePointAt(0) as number) - (ib[i].codePointAt(0) as number);
    if (d !== 0) return d;
  }
  return ia.length - ib.length;
}

function sortSpec(value: unknown): { column: SortColumn; desc: boolean } {
  const sortBy = value !== null && typeof value === 'object' ? (value as { column?: unknown; order?: unknown }) : {};
  const column: SortColumn = sortBy.column === 'created_at' || sortBy.column === 'updated_at' ? sortBy.column : 'name';
  const desc = typeof sortBy.order === 'string' && sortBy.order.toLowerCase() === 'desc';
  return { column, desc };
}

function folderEntry(name: string): Entry {
  return { name, time: null, item: { name, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null } };
}

function objectEntry(name: string, obj: R2Object): Entry {
  const uploaded = obj.uploaded.toISOString();
  return {
    name,
    time: uploaded,
    item: { name, id: objectId(obj), updated_at: uploaded, created_at: uploaded, last_accessed_at: uploaded, metadata: objectMetadata(obj) },
  };
}

export async function handleList(call: StorageCall, bucketSegment: string): Promise<Response> {
  const rule = await call.bucket(bucketSegment);
  const body = await readJsonBody(call.request);
  const prefix = listPrefix(typeof body.prefix === 'string' ? body.prefix : '');
  const limit = Math.min(intOr(body.limit, DEFAULT_LIMIT), STORAGE_LIST_MAX);
  const offset = intOr(body.offset, 0);
  const search = typeof body.search === 'string' ? body.search.toLowerCase() : '';
  const sort = sortSpec(body.sortBy);
  if (!(await call.allowed(rule, 'list'))) return jsonResponse(200, []);

  const base = `${rule.id}/${prefix === '' ? '' : `${prefix}/`}`;
  const store = call.store();
  const folders = new Set<string>();
  const entries: Entry[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const listed = await store.list({ prefix: base, delimiter: '/', cursor, limit: 1000, include: ['httpMetadata', 'customMetadata'] });
    for (const p of listed.delimitedPrefixes) {
      const name = p.slice(base.length).replace(/\/+$/, '');
      if (name !== '') folders.add(name);
    }
    for (const obj of listed.objects) {
      if (!obj.key.startsWith(base)) continue;
      const rest = obj.key.slice(base.length);
      const slash = rest.indexOf('/');
      // A store that ignores the delimiter returns deeper keys too: they stand for their first folder.
      if (slash === -1) entries.push(objectEntry(rest, obj));
      else if (slash > 0) folders.add(rest.slice(0, slash));
    }
    if (!listed.truncated) break;
    cursor = listed.cursor;
  }
  for (const name of folders) entries.push(folderEntry(name));

  const matching = search === '' ? entries : entries.filter((e) => e.name.toLowerCase().includes(search));
  matching.sort((a, b) => {
    if (sort.column !== 'name' && a.time !== b.time) {
      // Postgres order: NULLS LAST ascending, NULLS FIRST descending.
      if (a.time === null) return sort.desc ? -1 : 1;
      if (b.time === null) return sort.desc ? 1 : -1;
      return sort.desc ? (a.time < b.time ? 1 : -1) : a.time < b.time ? -1 : 1;
    }
    const byName = compareNames(a.name, b.name);
    return sort.column === 'name' && sort.desc ? -byName : byName;
  });
  return jsonResponse(200, matching.slice(offset, offset + limit).map((e) => e.item));
}
