// What a source of the radar found in a step of its own (`prepare`), kept in radar_staging until the import (roadmap WP 10.8).
//
// Why: PLAN rule 12. The result of a Workflow step is stored and shown by the platform, so it holds no name. A paid search and
// its import are two steps all the same, because a failed import must not pay again. So the names wait in our own table, and
// the step result says only how much was found.
//
//   putAside()    one row a run and source. A repeated step finds the row and asks nobody again.
//   takeAside()   what was put aside, for the import; as often as that is repeated
//   clearAside()  the names are gone, in a step after the import, whether it worked or not
//   briefOf()     the step result: numbers, yes or no, the length of a list, and the words of BRIEF_TEXT. Nothing else, so a
//                 new field of a source cannot bring a name into it.
//
// What a stopped run leaves behind is deleted after RADAR_STAGING_DAYS (rpc design_office_cleanup).

import type { RadarSourceKey } from '../../../shared/src/business/radar';
import type { Db, Filter } from '../db/postgrest';

const TABLE = 'radar_staging';
const WRITES = 3;
/** file: which file or page of the list was read; state: a code; modified: the date of the file. */
const BRIEF_TEXT = ['file', 'state', 'modified'];

/** The paid search was made and could not be kept. Not tried again in this run: that would pay again. */
export const NOT_KEPT = 'radar_not_kept';

const rowOf = (runId: string, source: RadarSourceKey): [Filter, Filter] => [['run_id', 'eq', runId], ['source', 'eq', source]];

export async function takeAside(db: Db, runId: string, source: RadarSourceKey): Promise<unknown> {
  const [row] = await db.select<{ found: unknown }>(TABLE, { columns: 'found', filters: rowOf(runId, source), limit: 1 });
  return row?.found ?? null;
}

export type Brief = Record<string, number | boolean | string>;
export function briefOf(found: unknown): Brief {
  const out: Brief = {};
  for (const [k, v] of Object.entries((found ?? {}) as Record<string, unknown>)) {
    if (Array.isArray(v)) out[k] = v.length;
    else if (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && BRIEF_TEXT.includes(k))) out[k] = v;
  }
  return out;
}

export async function putAside(db: Db, runId: string, source: RadarSourceKey, prepare: () => Promise<unknown>, now: () => Date): Promise<Brief> {
  const before = await takeAside(db, runId, source);
  if (before !== null) return briefOf(before);
  const found = await prepare();
  for (let i = 1; ; i++) {
    try {
      await db.insert(TABLE, { run_id: runId, source, found, created_at: now().toISOString() }, { onConflict: ['run_id', 'source'], ignoreDuplicates: false });
      return briefOf(found);
    } catch {
      if (i >= WRITES) throw new Error(NOT_KEPT);
    }
  }
}

export async function clearAside(db: Db, runId: string, source: RadarSourceKey): Promise<void> {
  await db.update(TABLE, { found: null }, { filters: rowOf(runId, source) });
}
