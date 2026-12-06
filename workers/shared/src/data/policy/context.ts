// Auth context of a principal: roles, tenant roles, customer and partner ids (PHASE7_SPEC.md §4.5, F7-11).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-3 implements the bodies.

import type { AuthContext, DataPrincipal, SqlDriver } from '../types';

/** One batch of four SELECTs for a user; empty sets for anon; the service principal never needs one. */
export async function buildAuthContext(driver: SqlDriver, p: DataPrincipal, now: string): Promise<AuthContext> {
  throw new Error('not implemented: WP7-3');
}
