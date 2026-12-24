// The Db port of a Worker env: D1Db when DB is bound, otherwise PostgrestDb (tests, until WP7-13)
// (PHASE7_SPEC.md §4.13, F7-20).

import { d1Driver } from '../../../shared/src/data/driver';
import type { SqlDriver } from '../../../shared/src/data/types';
import { createEngine } from '../../../shared/src/data/engine';
import { storeEffects, type EmitEnv } from '../business/events';
import { D1Db } from './d1';
import { PostgrestDb, type Db } from './postgrest';

/** A D1Db over `driver` that also stores what an RPC reports (attribution, business events), before rpc() returns and
 *  for at most EMIT_TIMEOUT_MS; a failure there never fails the call. */
export function d1Db(env: EmitEnv, driver: SqlDriver): Db {
  const db: D1Db = new D1Db(createEngine({ driver, onEffects: (effects) => storeEffects(env, db, effects) }));
  return db;
}

/** DB bound -> d1Db(env, d1Driver(env.DB)); otherwise new PostgrestDb({ url, serviceRoleKey, fetch }). */
export function dbFromEnv(env: EmitEnv & { DB?: D1Database; SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string }, fetchImpl?: typeof fetch): Db {
  if (env.DB) return d1Db(env, d1Driver(env.DB));
  return new PostgrestDb({ url: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY, fetch: fetchImpl });
}
