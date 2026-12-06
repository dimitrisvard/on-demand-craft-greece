// Router step 3b of microns-site: the data-plane prefixes on every host (PHASE7_SPEC.md §4.14, D7-3).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

import type { SiteDataEnv } from './env';

/** The five prefixes of §4.1 (+ '/__t2/' only under the T2 runtime guard, §5.5). */
export function isDataPlanePath(pathname: string): boolean {
  throw new Error('not implemented: WP7-7');
}

/** realtime → realtime stub; everything else → env.OPS.fetch(request) (no body buffering, no /api gates, no forward flag). */
export async function handleDataPlane(request: Request, env: SiteDataEnv, ctx: ExecutionContext): Promise<Response> {
  throw new Error('not implemented: WP7-7');
}
