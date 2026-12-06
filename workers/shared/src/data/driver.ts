// SqlDriver over a D1 binding and the mapping of D1 and SQLite failures to SqlErrorShape (PHASE7_SPEC.md §4.2,
// §4.4.9).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-2 implements the bodies.

import type { SqlDriver, SqlErrorShape } from './types';

/** SqlDriver over a D1 binding; `batch()` is one D1 batch (one transaction). Failures are mapped with sqlErrorShape(). */
export function d1Driver(db: D1Database): SqlDriver {
  throw new Error('not implemented: WP7-2');
}

/** Classifies a D1 or node:sqlite failure by its message patterns (§4.4.9). */
export function sqlErrorShape(err: unknown): SqlErrorShape {
  throw new Error('not implemented: WP7-2');
}
