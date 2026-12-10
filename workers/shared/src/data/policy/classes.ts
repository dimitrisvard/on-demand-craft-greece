// Policy classes a principal holds (PHASE7_SPEC.md §4.5). A table's rule list is OR-ed over the classes held, so
// holding more classes only ever widens access.

import type { AuthContext } from '../types';

export type PolicyClass = 'anon' | 'customer' | 'partner' | 'staff' | 'admin' | 'super_admin' | 'tenant_admin';

/** Every class, in the order rules are compiled. */
export const POLICY_CLASSES: readonly PolicyClass[] = Object.freeze([
  'anon', 'customer', 'partner', 'staff', 'admin', 'super_admin', 'tenant_admin',
] as const);

const ANON_ONLY: readonly PolicyClass[] = Object.freeze(['anon'] as const);

/**
 * Every principal holds 'anon' (public rows are public to signed-in users too); every signed-in user also holds
 * 'customer'; 'partner', 'staff', 'admin', 'super_admin' and 'tenant_admin' follow the context flags. The service
 * principal holds every class: it may do everything everywhere (compileRule grants it every row without a predicate,
 * and column guards and masks never apply to it).
 */
export function classesOf(ctx: AuthContext): readonly PolicyClass[] {
  const kind = ctx.principal.kind;
  if (kind === 'service') return POLICY_CLASSES;
  if (kind !== 'user') return ANON_ONLY;
  const held: PolicyClass[] = ['anon', 'customer'];
  if (ctx.partner) held.push('partner');
  if (ctx.staff) held.push('staff');
  if (ctx.admin) held.push('admin');
  if (ctx.superAdmin) held.push('super_admin');
  if (ctx.tenantAdminIds.length > 0) held.push('tenant_admin');
  return held;
}
