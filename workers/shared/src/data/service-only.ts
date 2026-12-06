// In-process handler of the mail Worker: /rest/v1 as the service principal only (PHASE7_SPEC.md §4.13).
// Imports engine.ts and rest.ts only: never principal.ts, session-token.ts or jose (the mail bundle stays
// dependency-free, G7-h).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

import type { InProcessHandler } from './inprocess';
import type { SqlDriver } from './types';

/** principal 'service' when `o.service` is true, else 401 PGRST301 "service key required". */
export function createServiceOnlyHandler(o: { driver: SqlDriver }): InProcessHandler {
  throw new Error('not implemented: WP7-7');
}
