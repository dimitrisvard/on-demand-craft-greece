// Role checks of the function router (PHASE7_SPEC.md §4.11): the role sets every WP7-8a and WP7-8b handler uses.
// Wave-0 stub (WP7-0): the exported names, values and signatures are the frozen contract (G7-10, BA7-11); WP7-8a
// implements the body of roleGate. Handlers import these sets and never copy the role lists.

import type { FnContext } from './registry';

/** user_roles values of STAFF. The tenant role super_admin also counts, as in the policies (AuthContext.staff, §4.5). */
export const STAFF_ROLES: readonly string[] = ['admin', 'sales_rep', 'production_manager', 'accountant'];

/** ADMIN_FN: the ADMIN_ROLES list of supabase/functions/xometry-review/index.ts (user_roles values only). */
export const ADMIN_FN_ROLES: readonly string[] = ['admin', 'sales_rep', 'production_manager', 'accountant'];

/** user_roles values of a partner (AuthContext.partner, §4.5). */
export const PARTNER_ROLES: readonly string[] = ['partner_seller', 'supplier'];

/**
 * 'STAFF' = AuthContext.staff (a role of STAFF_ROLES, or the tenant role super_admin);
 * 'STAFF_OR_PARTNER' = AuthContext.staff or AuthContext.partner (§4.11 rows 6, 10);
 * 'ADMIN_FN' = a role of ADMIN_FN_ROLES in AuthContext.roles (§4.11 row 34).
 */
export type FnRoleSet = 'STAFF' | 'STAFF_OR_PARTNER' | 'ADMIN_FN';

/** The function's own error bodies (§4.11: each handler keeps the bodies of the function it ports). */
export interface RoleGateBodies { unauthenticated: unknown; forbidden: unknown }

/**
 * null when the caller holds `set`; otherwise the answer to return at once, JSON with
 * `Content-Type: application/json`: 401 with `bodies.unauthenticated` when fc.principal is not a user or fc.auth is
 * null (the router resolves the principal from the access token only, so a function never sees the service
 * principal); 403 with `bodies.forbidden` for a signed-in user outside `set`.
 */
export function roleGate(fc: FnContext, set: FnRoleSet, bodies: RoleGateBodies): Response | null {
  throw new Error('not implemented: WP7-8a');
}
