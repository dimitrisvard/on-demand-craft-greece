// Site adapter over the shared Supabase JWT check: reads the bearer, checks the names it needs and turns the
// verified user into a Principal. Needs SUPABASE_URL and SUPABASE_ANON_KEY (Phase 1 names) only.
// Local mode (PHASE7_SPEC.md §4.9.6, F7-14): when AUTH_JWT_SECRET and DB are both bound, the token is verified in
// this Worker (signature, issuer, session state on D1, roles from user_roles); otherwise the unchanged remote check
// runs (GET {SUPABASE_URL}/auth/v1/user, answered by ops in-process after the cutover).

import { missingNames } from '../../../shared/src/http/env-check';
import { bearerToken, classOfRoles, verifySupabaseJwt, type LocalAuthConfig } from '../../../shared/src/auth/supabase-jwt';
import { d1SessionChecker, type SessionChecker } from '../../../shared/src/auth/session-token';
import { authIssuer, DEFAULT_SITE_ORIGIN } from '../../../shared/src/data/constants';
import type { Principal } from '../../../shared/src/http/rpc';
import type { SiteDataEnv } from '../data/env';
import type { Env } from '../env';

export const USER_AUTH_NAMES = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'] as const;

export type UserAuth =
  | { kind: 'none' }                                     // no bearer token
  | { kind: 'user'; principal: Principal; token: string }
  | { kind: 'invalid' }                                  // refused: 401
  | { kind: 'unavailable' }                              // Supabase unreachable: 503
  | { kind: 'config'; missing: string[] };

// One session checker per isolate and D1 binding (§4.9.6).
const checkers = new WeakMap<D1Database, SessionChecker>();

async function rolesFromD1(db: D1Database, uid: string): Promise<string[] | 'unavailable'> {
  try {
    const result = await db.prepare('SELECT role FROM user_roles WHERE user_id = ?').bind(uid).all<{ role: unknown }>();
    return (result.results ?? []).map((row) => row.role).filter((role): role is string => typeof role === 'string');
  } catch {
    return 'unavailable';
  }
}

/** The local verification config when AUTH_JWT_SECRET and DB are both bound; undefined otherwise. */
export function siteLocalAuth(env: Env): LocalAuthConfig | undefined {
  const { AUTH_JWT_SECRET: secret, DB: db } = env as SiteDataEnv;
  if (!secret || !db) return undefined;
  let sessions = checkers.get(db);
  if (!sessions) {
    sessions = d1SessionChecker(db);
    checkers.set(db, sessions);
  }
  return {
    jwtSecret: secret,
    issuer: authIssuer(env.SITE_ORIGIN || DEFAULT_SITE_ORIGIN),
    sessions,
    rolesOf: (uid) => rolesFromD1(db, uid),
  };
}

export async function userAuth(request: Request, env: Env): Promise<UserAuth> {
  const token = bearerToken(request.headers);
  if (!token) return { kind: 'none' };
  const missing = missingNames(env, USER_AUTH_NAMES);
  if (missing.length) return { kind: 'config', missing };
  const local = siteLocalAuth(env);
  const result = await verifySupabaseJwt(token, local
    ? { supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, local }
    : { supabaseUrl: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY });
  if (!result.ok) return result.status === 503 ? { kind: 'unavailable' } : { kind: 'invalid' };
  const { uid, email, roles } = result.user;
  const principal: Principal = { class: classOfRoles(roles), uid, roles };
  if (email) principal.email = email;
  return { kind: 'user', principal, token };
}
