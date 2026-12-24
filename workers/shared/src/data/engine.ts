// Programmatic API of the data engine: parse-free reads and writes under the policies, hooks and RPC registry
// (PHASE7_SPEC.md §4.2, §4.6.4, D7-3).
//
// Every failure leaves the engine as a DataError (§4.4.8): driver failures are classified by sqlErrorShape() and
// mapped with the table and command of the statement; codec failures are 400s with their SQLSTATE; a statement the
// builder would send over a D1 limit is refused as 400 PGRST100. An idempotent read whose database was unavailable
// is retried once.

import { CodecError, nowCanonical } from './codec';
import { SqlError, sqlErrorShape } from './driver';
import { dataLog, parseError, permissionDenied, pgError, sqlFailure } from './errors';
import type { SqlFailureContext } from './errors';
import { updatedAtTables } from './hooks';
import { buildAuthContext } from './policy/context';
import { RPCS, RpcError } from './rpc/registry';
import type { RpcSpec } from './rpc/registry';
import type { RpcEffect } from '../business/events';
import { SCHEMA } from './schema.generated';
import { buildContext, buildRead, encodeOrFail } from './sql/build-read';
import type { BuildContext, ReadSpec } from './sql/build-read';
import { rowKeyIn } from './sql/build-write';
import { SqlLimitError } from './sql/json-expr';
import { DataError } from './types';
import type {
  AuthContext,
  ColumnKind,
  Condition,
  DataPrincipal,
  Logic,
  ReadQuery,
  ReadResult,
  SchemaMeta,
  SqlDriver,
  SqlResult,
  SqlStatement,
  WriteOptions,
  WriteResult,
} from './types';
import type { WriteCore } from './write/defaults';
import { runDelete } from './write/delete';
import { runInsert } from './write/insert';
import { runUpdate } from './write/update';

export interface EngineOptions {
  driver: SqlDriver;
  schema?: SchemaMeta;
  now?: () => Date;
  uuid?: () => string;
  /** Receives what a successful RPC reported (business/events.ts). A failure here never fails the call. */
  onEffects?: (effects: readonly RpcEffect[]) => void | Promise<void>;
}

export interface DataEngine {
  readonly schema: SchemaMeta;
  /** WP7-3 builds it; one batch, per call. */
  context(p: DataPrincipal): Promise<AuthContext>;
  select(table: string, q: ReadQuery, ctx: AuthContext): Promise<ReadResult>;
  insert(table: string, rows: ReadonlyArray<Record<string, unknown>>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  update(table: string, patch: Record<string, unknown>, where: ReadonlyArray<Condition | Logic>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  delete(table: string, where: ReadonlyArray<Condition | Logic>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  rpc(name: string, args: Record<string, unknown>, ctx: AuthContext, via: 'rest' | 'server'): Promise<{ value: unknown; kind: 'rows' | 'scalar' | 'scalars' | 'json' | 'void' }>;
}

/** The context of the service principal (it never needs a lookup, §4.5). */
export function serviceContext(now: string): AuthContext {
  return {
    principal: { kind: 'service' },
    uid: null,
    email: null,
    roles: [],
    staff: false,
    admin: false,
    superAdmin: false,
    partner: false,
    customerIds: [],
    partnerIds: [],
    tenantIds: [],
    tenantAdminIds: [],
    now,
  };
}

/** Maps any failure on the way to a DataError; programming errors other than driver failures propagate unchanged. */
function toDataError(e: unknown, c: SqlFailureContext): unknown {
  if (e instanceof DataError) return e;
  if (e instanceof CodecError) return pgError(400, e.code, e.message);
  if (e instanceof RpcError) return pgError(e.status, e.code, e.message, e.details);
  if (e instanceof SqlLimitError) {
    dataLog('statement refused', { table: c.table, command: c.command, limit: e.limit });
    return parseError('The request is too large for one statement');
  }
  if (e instanceof SqlError) return sqlFailure(e.shape, c);
  return e;
}

function isDriverFailure(e: unknown): boolean {
  return !(e instanceof DataError) && !(e instanceof CodecError) && !(e instanceof RpcError) && !(e instanceof SqlLimitError);
}

/** Throws DataError; never a driver error. `schema` defaults to SCHEMA of schema.generated.ts. */
export function createEngine(o: EngineOptions): DataEngine {
  const schema = o.schema ?? SCHEMA;
  const driver = o.driver;
  const clock = o.now ?? (() => new Date());
  const uuid = o.uuid ?? (() => crypto.randomUUID());
  let updatedAt: ReadonlySet<string> | null = null;

  /** Runs driver work and wraps a failure of the driver as SqlError (so it is classified exactly once). */
  async function driverCall<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof SqlError || !isDriverFailure(e)) throw e;
      throw new SqlError(sqlErrorShape(e), e);
    }
  }

  async function batch(stmts: SqlStatement[], fail: SqlFailureContext): Promise<SqlResult[]> {
    try {
      if (stmts.length === 1) return [await driverCall(() => driver.all(stmts[0]))];
      return await driverCall(() => driver.batch(stmts));
    } catch (e) {
      throw toDataError(e, fail);
    }
  }

  /** A read: one statement or a batch of two; retried once when the database was unavailable. */
  async function read(stmts: SqlStatement[], fail: SqlFailureContext): Promise<SqlResult[]> {
    try {
      return await batch(stmts, fail);
    } catch (e) {
      if (e instanceof DataError && e.body.code === 'PGRST000') return batch(stmts, fail);
      throw e;
    }
  }

  async function runRead(bc: BuildContext, table: string, spec: ReadSpec): Promise<{ rows: Array<{ j: unknown; k: string | null }>; total: number | null }> {
    const fail: SqlFailureContext = { table, command: 'select', principal: bc.ctx.principal, schema };
    let stmts;
    try {
      stmts = buildRead(bc, table, spec);
    } catch (e) {
      throw toDataError(e, fail);
    }
    const results = await read(stmts.count ? [stmts.rows, stmts.count] : [stmts.rows], fail);
    const rows = results[0].rows.map((r) => ({ j: JSON.parse(String(r.j)) as unknown, k: r.k === undefined ? null : String(r.k) }));
    const total = stmts.count ? Number(results[1].rows[0]?.n ?? 0) : null;
    return { rows, total };
  }

  /** The driver handed to RPC bodies: same database, failures classified like the engine's own. */
  const rpcDriver: SqlDriver = {
    all: (stmt) => driverCall(() => driver.all(stmt)),
    batch: (stmts) => driverCall(() => driver.batch(stmts)),
  };

  const core: WriteCore = {
    schema,
    uuid,
    updatedAtTables() {
      updatedAt ??= new Set(updatedAtTables(schema));
      return updatedAt;
    },
    batch(stmts, fail, bc) {
      return batch(stmts, { ...fail, schema, principal: bc.ctx.principal });
    },
    async readByKeys(bc, table, items, keys) {
      const meta = schema.tables[table];
      const out = new Map<string, unknown>();
      if (keys.length === 0) return out;
      const r = await runRead(buildContext(schema, bc.ctx), table, {
        select: items,
        where: [],
        order: [],
        limit: null,
        offset: null,
        count: false,
        extra: rowKeyIn(meta, keys, 't0'),
        withKey: true,
        uncapped: true,
      });
      for (const row of r.rows) if (row.k !== null) out.set(row.k, row.j);
      return out;
    },
  };

  async function guarded<T>(fail: Omit<SqlFailureContext, 'schema'>, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      throw toDataError(e, { ...fail, schema });
    }
  }

  const engine: DataEngine = {
    schema,

    async context(p: DataPrincipal): Promise<AuthContext> {
      const now = nowCanonical(clock());
      if (p.kind === 'service') return serviceContext(now);
      return guarded({ table: 'auth_users', command: 'select', principal: p }, () => driverCall(() => buildAuthContext(driver, p, now)));
    },

    async select(table: string, q: ReadQuery, ctx: AuthContext): Promise<ReadResult> {
      const bc = buildContext(schema, ctx);
      const r = await runRead(bc, table, {
        select: q.select.length > 0 ? q.select : [{ kind: 'star' }],
        where: q.where,
        order: q.order,
        limit: q.limit,
        offset: q.offset,
        count: q.count,
      });
      if (q.single && r.rows.length !== 1) throw pgError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${r.rows.length} rows`);
      return { rows: r.rows.map((x) => x.j), total: r.total };
    },

    insert(table, rows, o, ctx) {
      const bc = buildContext(schema, ctx);
      return guarded({ table, command: o.resolution ? 'upsert' : 'insert', principal: ctx.principal }, () => runInsert(core, bc, table, rows, o));
    },

    update(table, patch, where, o, ctx) {
      const bc = buildContext(schema, ctx);
      return guarded({ table, command: 'update', principal: ctx.principal }, () => runUpdate(core, bc, table, patch, where, o));
    },

    delete(table, where, o, ctx) {
      const bc = buildContext(schema, ctx);
      return guarded({ table, command: 'delete', principal: ctx.principal }, () => runDelete(core, bc, table, where, o));
    },

    async rpc(name, args, ctx, via) {
      const spec: RpcSpec | undefined = Object.prototype.hasOwnProperty.call(RPCS, name) ? RPCS[name] : undefined;
      if (!spec) throw functionNotFound(name, args);
      checkRpcArgs(spec, name, args);
      if (via === 'rest' && ctx.principal.kind !== 'service') {
        const allowed = spec.callers.includes(ctx.principal.kind === 'anon' ? 'anon' : 'signed_in');
        if (!allowed) throw permissionDenied(ctx.principal, `permission denied for function ${name}`);
      }
      const effects: RpcEffect[] = [];
      const value = await guarded({ table: name, command: 'rpc', principal: ctx.principal }, () =>
        spec.run({ ...args }, { driver: rpcDriver, engine, ctx, now: new Date(Date.parse(ctx.now)), uuid, effect: (e) => void effects.push(e) }),
      );
      if (effects.length > 0 && o.onEffects) {
        try {
          await o.onEffects(effects);
        } catch {
          dataLog('rpc effects failed', { fn: name });
        }
      }
      return { value: spec.result === 'void' ? null : (value ?? null), kind: spec.result };
    },
  };
  return engine;
}

function functionNotFound(name: string, args: Record<string, unknown>): DataError {
  const keys = Object.keys(args).sort();
  const message = keys.length === 0
    ? `Could not find the function public.${name} without parameters in the schema cache`
    : `Could not find the function public.${name}(${keys.join(', ')}) in the schema cache`;
  return pgError(404, 'PGRST202', message, `Searched for the function public.${name}${keys.length === 0 ? ' without parameters' : ` with parameters ${keys.join(', ')}`}, but no matches were found in the schema cache.`);
}

/** Arguments must name the function's parameters (unknown or missing required ones → PGRST202) and encode. */
function checkRpcArgs(spec: RpcSpec, name: string, args: Record<string, unknown>): void {
  for (const key of Object.keys(args)) {
    if (!Object.prototype.hasOwnProperty.call(spec.args, key)) throw functionNotFound(name, args);
  }
  for (const [key, a] of Object.entries(spec.args)) {
    const v = args[key];
    if (v === undefined) {
      if (a.required) throw functionNotFound(name, args);
      continue;
    }
    if (v === null || a.kind === 'json_object' || a.kind === 'json') continue;
    encodeOrFail({ name: key, kind: a.kind as ColumnKind, pgType: a.kind, nullable: true, default: null }, v);
  }
}
