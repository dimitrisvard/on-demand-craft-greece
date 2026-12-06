// xometry-review (PHASE7_SPEC.md §4.11 row 34).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-8b implements the bodies.
// The handler names are frozen as well: the WP7-8a registry (registry.ts) imports them.

import type { FnContext } from './registry';

/** /functions/v1/xometry-review (ADMIN_FN). */
export async function xometryReview(request: Request, rest: string, fc: FnContext): Promise<Response> {
  throw new Error('not implemented: WP7-8b');
}
