// Principal of a data-plane request: service (in-process only), anon or a verified user (PHASE7_SPEC.md §4.5, F7-5).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

import type { DataPrincipal, SessionChecker } from './types';

// §4.5 declares these here; they live in types.ts so the auth package shares them without importing this module (BA7-3).
export type { SessionChecker, SessionState } from './types';

export interface ResolveOptions {
  jwtSecret: string | undefined;
  issuer: string;
  sessions: SessionChecker;
  /** undefined on the public plane (F7-5). */
  inProcessServiceKey: string | undefined;
}

export type ResolveResult =
  | { ok: true; principal: DataPrincipal }
  | { ok: false; status: 401 | 503; code: 'PGRST301' | 'PGRST000'; message: string };

export async function resolvePrincipal(headers: Headers, o: ResolveOptions): Promise<ResolveResult> {
  throw new Error('not implemented: WP7-7');
}
