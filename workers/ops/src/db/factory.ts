// The Db port of a Worker env: D1Db when DB is bound, otherwise PostgrestDb (tests, until WP7-13)
// (PHASE7_SPEC.md §4.13, F7-20).

import { d1Driver } from '../../../shared/src/data/driver';
import { createEngine } from '../../../shared/src/data/engine';
import { D1Db } from './d1';
import { PostgrestDb, type Db } from './postgrest';

/** DB bound -> new D1Db(createEngine({ driver: d1Driver(env.DB) })); otherwise new PostgrestDb({ url, serviceRoleKey, fetch }). */
export function dbFromEnv(env: { DB?: D1Database; SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string }, fetchImpl?: typeof fetch): Db {
  if (env.DB) return new D1Db(createEngine({ driver: d1Driver(env.DB) }));
  return new PostgrestDb({ url: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY, fetch: fetchImpl });
}
