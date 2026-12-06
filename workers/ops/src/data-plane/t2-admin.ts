// T2-only admin endpoint /__t2/data of the ops data plane: seeds, row reads, reset, token minting and fault
// injection for the T2 harness (PHASE7_SPEC.md §5.5).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-11 implements the bodies.

import type { DataPlaneEnv } from './env';

/**
 * Called by the data-plane app for /__t2/data. Answers 404 unless t2SeamsAllowed(env, url) holds and
 * T2_DATA_ADMIN is '1'; acts as the service principal. New signature, not in §4 (BA7-8).
 */
export async function handleT2Admin(request: Request, env: DataPlaneEnv): Promise<Response> {
  throw new Error('not implemented: WP7-11');
}

/** Modes of the `{op: 'fault', match, mode, once}` registration of /__t2/data (§5.5). */
export type T2FaultMode = 'status500' | 'throw' | 'hang';

/**
 * The fault registered through /__t2/data that matches this request, or null (BA7-9). The data-plane app (WP7-7)
 * calls it first for every request, before routing, and applies the mode: 'status500' answers 500 with no body;
 * 'throw' throws inside the app's top-level catch (so the surface's 503 answer of §4.14 follows); 'hang' awaits a
 * promise that never settles. Returns null at once, without calling t2SeamsAllowed, unless T2_DATA_ADMIN is '1';
 * then null unless t2SeamsAllowed(env, new URL(request.url)) holds. Matching (`match`) and `once` are WP7-11's: a
 * `once` fault is consumed by the call that returns it. Faults live in isolate memory (the app and /__t2/data run in
 * the same ops isolate).
 * Stub: null without T2_DATA_ADMIN, so the app can call it before WP7-11 lands.
 */
export function t2FaultFor(request: Request, env: DataPlaneEnv): T2FaultMode | null {
  if (env.T2_DATA_ADMIN !== '1') return null;
  throw new Error('not implemented: WP7-11');
}
