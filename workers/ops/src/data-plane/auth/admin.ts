// Auth admin core used in-process by the partner functions (PHASE7_SPEC.md §4.9.5, F7-19).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-5 implements the bodies.

import type { SessionChecker, SqlDriver } from '../../../../shared/src/data/types';

export interface AuthCore { db: SqlDriver; now(): Date; uuid(): string; sessions: SessionChecker }

export async function findUserByEmail(core: AuthCore, email: string): Promise<{ id: string; email: string } | null> {
  throw new Error('not implemented: WP7-5');
}

/** user_roles non-empty and a subset of {partner_seller, supplier}, and no user_tenant_roles row. */
export async function isPartnerOnlyUser(core: AuthCore, userId: string): Promise<boolean> {
  throw new Error('not implemented: WP7-5');
}

/** Confirmed user, no customer row, user_roles partner_seller. */
export async function createUser(core: AuthCore, o: { email: string; password: string; role: 'partner_seller' }): Promise<{ id: string }> {
  throw new Error('not implemented: WP7-5');
}

/**
 * Cost 10; in the same batch every session and refresh token of the user revoked and unused one-time tokens marked
 * used; core.sessions.invalidate(<those ids>).
 */
export async function setPassword(core: AuthCore, userId: string, password: string): Promise<void> {
  throw new Error('not implemented: WP7-5');
}
