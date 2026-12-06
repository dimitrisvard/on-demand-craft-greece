// The ops data-plane app: CORS, principal, then /rest/v1, /auth/v1, /storage/v1 and /functions/v1, with a top-level
// 503 catch (PHASE7_SPEC.md §2.1, §4.14, F7-1).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

import type { DataPlaneEnv } from './env';

/** `o.service` is true only for an in-process call that passed the F7-5 rule; the public plane never sets it. */
export async function handleDataPlane(request: Request, env: DataPlaneEnv, ctx: ExecutionContext, o?: { service: boolean }): Promise<Response> {
  throw new Error('not implemented: WP7-7');
}
