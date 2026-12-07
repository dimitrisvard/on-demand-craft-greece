// Database port on D1 through the data engine as the service principal (PHASE7_SPEC.md §4.13, F7-20): the same
// contract as PostgrestDb (postgrest.ts), including the error codes.
//
// Rules (the PostgrestDb behaviour, reproduced over the engine API instead of HTTP)
//   - Every call runs as the service principal with a context built per call, so a long-lived instance (a Durable
//     Object, a Workflow) gets the request time of each call for defaults, hooks and RPCs.
//   - Filters map one to one onto engine conditions: eq/gte/lt with the value as text (the engine encodes it for the
//     column kind, timestamps canonicalised); in with every element as text; cs/ov with the elements as one JSON
//     array; is null/true/false; ilike with %, _ and \ escaped, so it is an exact case-insensitive match. An ilike
//     value containing '*' answers no rows (and an update with one changes nothing), as PostgrestDb does.
//   - `columns` and a string `returning` are PostgREST select lists (parsed by the engine's select grammar inside
//     the error mapping, so a malformed list is DbError(400, 'PGRST100') on every call); `returning: true` is '*';
//     without `returning` a write answers [] (return=minimal).
//   - insert with onConflict: ignoreDuplicates true (the default) = ignore-duplicates (an existing row is left as it
//     is and not returned), false = merge-duplicates. onConflict is passed to the engine unchanged (aliases and null
//     variants of a key are resolved there).
//   - A DataError becomes DbError(status, PostgREST code); the message carries the status and the code only, never
//     a value. Any other failure propagates unchanged.

import type { DataEngine } from '../../../shared/src/data/engine';
import { parseSelect } from '../../../shared/src/data/query/parse-select';
import { DataError } from '../../../shared/src/data/types';
import type { AuthContext, Condition, SelectItem, WriteOptions } from '../../../shared/src/data/types';
import { DbError, escapeLike, unmatchableFilter } from './postgrest';
import type { Db, Filter, InsertOptions, Row, SelectOptions, UpdateOptions } from './postgrest';

const STAR: readonly SelectItem[] = Object.freeze([{ kind: 'star' }]) as readonly SelectItem[];

function checkName(kind: string, name: string): void {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`invalid ${kind} name: ${name}`);
}

/** A select list of the port (default and '*' = every column). */
function selectItems(list: string | undefined): readonly SelectItem[] {
  if (list === undefined || list.trim() === '' || list.trim() === '*') return STAR;
  return parseSelect(list);
}

function returningItems(returning: boolean | string | undefined): readonly SelectItem[] | null {
  if (returning === undefined || returning === false) return null;
  return returning === true ? STAR : selectItems(returning);
}

/** One port filter as an engine condition. */
export function filterCondition(f: Filter): Condition {
  const [column, op, value] = f;
  if (!/^[a-z_][a-z0-9_]*$/.test(column)) throw new Error(`invalid filter column: ${column}`);
  const base = { kind: 'cond' as const, column, negate: false };
  switch (op) {
    case 'eq':
    case 'gte':
    case 'lt':
      return { ...base, op, value: String(value) };
    case 'is':
      return { ...base, op, value: value === null ? 'null' : String(value) };
    case 'in':
      return { ...base, op, value: (value as ReadonlyArray<string | number>).map((v) => String(v)) };
    case 'cs':
    case 'ov':
      return { ...base, op, value: JSON.stringify(value as ReadonlyArray<string | number>) };
    case 'ilike':
      return { ...base, op, value: escapeLike(String(value)) };
  }
}

function writeOptions(o: Partial<WriteOptions>): WriteOptions {
  return { onConflict: null, resolution: null, returning: null, missingDefault: false, columns: null, single: false, ...o };
}

export class D1Db implements Db {
  private readonly engine: DataEngine;

  constructor(engine: DataEngine) {
    this.engine = engine;
  }

  /** Runs one engine call as the service principal; DataError → DbError(status, code). */
  private async run<T>(method: string, target: string, fn: (ctx: AuthContext) => Promise<T>): Promise<T> {
    try {
      return await fn(await this.engine.context({ kind: 'service' }));
    } catch (e) {
      if (e instanceof DataError) {
        const code = e.body.code || null;
        throw new DbError(e.status, code, `d1 ${method} ${target}: ${e.status}${code ? ` ${code}` : ''}`);
      }
      throw e;
    }
  }

  async select<T extends Row = Row>(table: string, o: SelectOptions = {}): Promise<T[]> {
    checkName('table', table);
    if (unmatchableFilter(o.filters)) return [];
    const where = (o.filters ?? []).map(filterCondition);
    return this.run('GET', table, async (ctx) => {
      const r = await this.engine.select(
        table,
        {
          select: selectItems(o.columns),
          where,
          order: (o.order ?? []).map((x) => ({ column: x.column, desc: x.ascending === false, nulls: null })),
          limit: o.limit ?? null,
          offset: null,
          count: false,
          single: false,
          head: false,
        },
        ctx,
      );
      return r.rows as T[];
    });
  }

  async insert<T extends Row = Row>(table: string, rows: Row | readonly Row[], o: InsertOptions = {}): Promise<T[]> {
    checkName('table', table);
    const list = (Array.isArray(rows) ? rows : [rows]) as ReadonlyArray<Record<string, unknown>>;
    const conflict = o.onConflict?.length ? [...o.onConflict] : null;
    return this.run('POST', table, async (ctx) => {
      // Parsed inside run(): a malformed list is DbError(400, 'PGRST100'), as PostgrestDb answers.
      const returning = returningItems(o.returning);
      const r = await this.engine.insert(
        table,
        list,
        writeOptions({ onConflict: conflict, resolution: conflict ? (o.ignoreDuplicates === false ? 'merge' : 'ignore') : null, returning }),
        ctx,
      );
      return returning ? ((r.rows ?? []) as T[]) : [];
    });
  }

  async update<T extends Row = Row>(table: string, patch: Row, o: UpdateOptions): Promise<T[]> {
    checkName('table', table);
    if (!o?.filters?.length) throw new Error('update needs at least one filter');
    if (unmatchableFilter(o.filters)) return [];
    const where = o.filters.map(filterCondition);
    return this.run('PATCH', table, async (ctx) => {
      const returning = returningItems(o.returning);
      const r = await this.engine.update(table, patch as Record<string, unknown>, where, writeOptions({ returning }), ctx);
      return returning ? ((r.rows ?? []) as T[]) : [];
    });
  }

  async rpc<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    checkName('rpc', name);
    return this.run('POST', `rpc/${name}`, async (ctx) => (await this.engine.rpc(name, args, ctx, 'server')).value as T);
  }
}
