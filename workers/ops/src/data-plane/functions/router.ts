// The /functions/v1 surface: function router over the registry (PHASE7_SPEC.md §4.11, F7-23).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-8a implements the bodies.

import type { FnContext } from './registry';

/** `path` is the part after /functions/v1/ (e.g. 'leads-api/stats'). */
export async function handleFunctions(request: Request, path: string, fc: FnContext): Promise<Response> {
  throw new Error('not implemented: WP7-8a');
}
