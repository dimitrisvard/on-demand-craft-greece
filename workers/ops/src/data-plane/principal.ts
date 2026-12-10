// Principal resolution of the ops data-plane app (PHASE7_SPEC.md §4.5, F7-5).
//
// Rules
//   - One SessionChecker per isolate and D1 binding (§4.9.6): the app hands the same checker to handleAuth,
//     resolvePrincipal and FnContext.sessions (BA7-2), so a logout, a refresh-reuse revocation or a password change
//     handled in this isolate is refused by every surface of this isolate at once.
//   - The in-process service key is offered to resolvePrincipal only for a call the interceptor marked as service
//     (`service` true, F7-5); the public plane never passes it, so it never grants the service principal.

import { d1SessionChecker } from '../../../shared/src/auth/session-token';
import { authIssuer, DEFAULT_SITE_ORIGIN } from '../../../shared/src/data/constants';
import { resolvePrincipal, type ResolveResult } from '../../../shared/src/data/principal';
import type { SessionChecker } from '../../../shared/src/data/types';
import type { DataPlaneEnv } from './env';

const checkers = new WeakMap<D1Database, SessionChecker>();

/** The per-isolate session checker of a D1 binding. */
export function sessionCheckerFor(db: D1Database): SessionChecker {
  let checker = checkers.get(db);
  if (!checker) {
    checker = d1SessionChecker(db);
    checkers.set(db, checker);
  }
  return checker;
}

/** The access-token issuer of this Worker: `${SITE_ORIGIN}/auth/v1`. */
export function dataIssuer(env: Pick<DataPlaneEnv, 'SITE_ORIGIN'>): string {
  return authIssuer(env.SITE_ORIGIN || DEFAULT_SITE_ORIGIN);
}

/** The principal of a data-plane request (§4.5); `service` is the interceptor's F7-5 decision. */
export function resolveDataPrincipal(request: Request, env: DataPlaneEnv, sessions: SessionChecker, service: boolean): Promise<ResolveResult> {
  return resolvePrincipal(request.headers, {
    jwtSecret: env.AUTH_JWT_SECRET || undefined,
    issuer: dataIssuer(env),
    sessions,
    inProcessServiceKey: service ? env.SUPABASE_SERVICE_ROLE_KEY : undefined,
  });
}
