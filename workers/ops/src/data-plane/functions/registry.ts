// Registry of the routed function names (PHASE7_SPEC.md §4.11, D7-11).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-8a implements the bodies.

import type { DataEngine } from '../../../../shared/src/data/engine';
import type { AuthContext, DataPrincipal, SessionChecker, SqlDriver } from '../../../../shared/src/data/types';
import type { DataPlaneEnv } from '../env';

/**
 * Built per request by the data-plane app (WP7-7). BA7-2 adds `driver`, `sessions`, `now` and `uuid` to the §4.11
 * fields: the app passes the driver its engine runs on, its one per-isolate SessionChecker (the same checker it hands
 * handleAuth and resolvePrincipal, §4.9.6) and the clock and id source it hands handleAuth. A handler that needs the
 * auth core builds it from these (`{ db: fc.driver, now: fc.now, uuid: fc.uuid, sessions: fc.sessions }`, §4.9.5),
 * so a revocation by setPassword() reaches the checker that resolves principals in this isolate at once. Handlers
 * never build a second d1SessionChecker.
 */
export interface FnContext {
  env: DataPlaneEnv;
  ctx: ExecutionContext;
  principal: DataPrincipal;
  auth: AuthContext | null;
  engine: DataEngine;
  driver: SqlDriver;
  sessions: SessionChecker;
  now(): Date;
  uuid(): string;
}

/** `rest` is the path after /functions/v1/<name> ('' or '/…'). */
export type FnHandler = (request: Request, rest: string, fc: FnContext) => Promise<Response>;

/** The 17 routed names of §4.11 (the 17 dropped names answer 404). Stub: empty until WP7-8a. */
export const FUNCTIONS: Readonly<Record<string, FnHandler>> = {};
