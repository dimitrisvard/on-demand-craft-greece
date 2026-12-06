// Policy classes a principal holds (PHASE7_SPEC.md §4.5).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-3 implements the bodies.

import type { AuthContext } from '../types';

export type PolicyClass = 'anon' | 'customer' | 'partner' | 'staff' | 'admin' | 'super_admin' | 'tenant_admin';

/** Every principal holds 'anon'; every signed-in user also 'customer'; the others when the context flags say so. */
export function classesOf(ctx: AuthContext): readonly PolicyClass[] {
  throw new Error('not implemented: WP7-3');
}
