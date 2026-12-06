// Column value guards (PHASE7_SPEC.md §4.6.3, F7-28): a guarded column may carry its permitted value only.
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-3 implements the bodies.

import type { AuthContext } from '../types';
import type { PolicyClass } from './classes';

export interface ColumnGuard {
  column: string;
  /** The guard does not apply when the principal holds one of these classes; service is always exempt. */
  exempt: readonly PolicyClass[];
  /** Value as sent (undefined = column absent); false → 42501. */
  insert: 'free' | ((v: unknown, ctx: AuthContext) => boolean);
  update: 'free' | 'unchanged' | ((next: unknown, current: unknown, ctx: AuthContext) => boolean);
}

/** table -> guards (stub: empty until WP7-3). */
export const COLUMN_GUARDS: Readonly<Record<string, readonly ColumnGuard[]>> = {};
