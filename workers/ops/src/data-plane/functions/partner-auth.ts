// Partner account functions on the in-process auth core (PHASE7_SPEC.md §4.11 rows 5, 33, §4.9.5).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-8b implements the bodies.
// The handler names are frozen as well: the WP7-8a registry (registry.ts) imports them.

import type { FnContext } from './registry';

/** /functions/v1/create-partner-auth-user (STAFF). */
export async function createPartnerAuthUser(request: Request, rest: string, fc: FnContext): Promise<Response> {
  throw new Error('not implemented: WP7-8b');
}

/** /functions/v1/update-partner-password (STAFF; partner-only users). */
export async function updatePartnerPassword(request: Request, rest: string, fc: FnContext): Promise<Response> {
  throw new Error('not implemented: WP7-8b');
}
