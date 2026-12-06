// The Db port of a Worker env: D1Db when DB is bound, otherwise PostgrestDb (tests, until WP7-13)
// (PHASE7_SPEC.md §4.13, F7-20).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

import type { Db } from './postgrest';

/** DB bound -> new D1Db(createEngine({ driver: d1Driver(env.DB) })); otherwise new PostgrestDb({ url, serviceRoleKey, fetch }). */
export function dbFromEnv(env: { DB?: D1Database; SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string }, fetchImpl?: typeof fetch): Db {
  throw new Error('not implemented: WP7-7');
}
