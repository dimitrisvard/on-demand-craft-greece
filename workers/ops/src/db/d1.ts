// Database port on D1 through the data engine as the service principal (PHASE7_SPEC.md §4.13, F7-20): the same
// contract as PostgrestDb (postgrest.ts), including the error codes.
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

import type { DataEngine } from '../../../shared/src/data/engine';
import type { Db, InsertOptions, Row, SelectOptions, UpdateOptions } from './postgrest';

/**
 * Filter -> Condition; 'ilike' matched literally (escapeLike), a value with '*' answers no rows; returning true -> '*',
 * a string -> that select list; DataError -> DbError(status, code).
 */
export class D1Db implements Db {
  private readonly engine: DataEngine;

  constructor(engine: DataEngine) {
    this.engine = engine;
  }

  async select<T extends Row = Row>(table: string, o?: SelectOptions): Promise<T[]> {
    throw new Error('not implemented: WP7-7');
  }

  async insert<T extends Row = Row>(table: string, rows: Row | readonly Row[], o?: InsertOptions): Promise<T[]> {
    throw new Error('not implemented: WP7-7');
  }

  async update<T extends Row = Row>(table: string, patch: Row, o: UpdateOptions): Promise<T[]> {
    throw new Error('not implemented: WP7-7');
  }

  async rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    throw new Error('not implemented: WP7-7');
  }
}
