// PostgREST error bodies and the status map of the data plane (PHASE7_SPEC.md §4.4.8, §4.4.9, §4.14).

import { formatLogLine } from '../http/log';
import { AUTH_PREFIX, FUNCTIONS_PREFIX, POLICY_GUARD_TABLE, REALTIME_PREFIX, REST_PREFIX, STORAGE_PREFIX, SUPABASE_API_VERSION } from './constants';
import { DataError } from './types';
import type { DataPrincipal, ForeignKeyMeta, PostgrestErrorBody, SchemaMeta, SqlErrorShape } from './types';

export const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

// ===== Logging (G7-8: one line, no values, no bodies) =====

let logPrefix = '[microns-ops]';

/** The Worker prefix of the engine's own log lines (ops by default; the site and mail Workers set theirs). */
export function setDataLogPrefix(prefix: string): void {
  logPrefix = prefix;
}

/** One line `<prefix> data <event> key=value…`; callers pass table names, kinds and codes only. */
export function dataLog(event: string, fields?: Record<string, string | number | boolean | undefined>): void {
  console.warn(formatLogLine(logPrefix, `data ${event}`, fields));
}

// ===== Error values =====

export function pgError(status: number, code: string, message: string, details: string | null = null, hint: string | null = null): DataError {
  return new DataError(status, { code, details, hint, message });
}

/** 401 for the anonymous principal, 403 otherwise (§4.4.8 row 42501). */
export function deniedStatus(principal: DataPrincipal): number {
  return principal.kind === 'anon' ? 401 : 403;
}

export function permissionDenied(principal: DataPrincipal, message: string): DataError {
  return pgError(deniedStatus(principal), '42501', message);
}

export function rlsViolation(principal: DataPrincipal, table: string): DataError {
  return permissionDenied(principal, `new row violates row-level security policy for table "${table}"`);
}

export function tableNotFound(table: string): DataError {
  return pgError(404, 'PGRST205', `Could not find the table 'public.${table}' in the schema cache`);
}

export function columnNotFound(table: string, column: string): DataError {
  return pgError(400, '42703', `column ${table}.${column} does not exist`);
}

export function parseError(message: string, details: string | null = null): DataError {
  return pgError(400, 'PGRST100', message, details);
}

export function unavailable(): DataError {
  return pgError(503, 'PGRST000', 'Database temporarily unavailable');
}

export function singleRowError(rows: number): DataError {
  return pgError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${rows} rows`);
}

/** Context of the statement that failed, so constraint errors can name the table, FK and child table. */
export interface SqlFailureContext {
  table: string;
  command: 'select' | 'insert' | 'update' | 'delete' | 'upsert' | 'rpc';
  principal: DataPrincipal;
  schema: SchemaMeta;
  /** Columns the statement wrote (FK naming on insert/update). */
  columns?: readonly string[];
  /**
   * The constraint of the unique value rule whose guard statement is in the batch (policy/guards.ts
   * UNIQUE_VALUE_RULES): that guard writes NULL into _policy_guard when a written value is taken, and the failure
   * answers as this constraint's unique violation.
   */
  uniqueGuard?: string;
}

function firstForeignKey(fks: readonly ForeignKeyMeta[], columns: readonly string[] | undefined): ForeignKeyMeta | undefined {
  if (!columns) return fks[0];
  return fks.find((fk) => fk.columns.some((c) => columns.includes(c))) ?? fks[0];
}

/** The child table and FK that block a delete of `table`: the first referencing FK without a cascading action. */
function blockingChild(schema: SchemaMeta, table: string): { child: string; fk: ForeignKeyMeta } | null {
  let fallback: { child: string; fk: ForeignKeyMeta } | null = null;
  for (const t of Object.values(schema.tables)) {
    for (const fk of t.foreignKeys) {
      if (fk.refTable !== table) continue;
      if (fk.onDelete === 'NO ACTION' || fk.onDelete === 'RESTRICT') return { child: t.name, fk };
      fallback ??= { child: t.name, fk };
    }
  }
  return fallback;
}

/** Maps a classified driver failure to the PostgREST error the engine answers (§4.4.8, §4.4.9). */
export function sqlFailure(shape: SqlErrorShape, c: SqlFailureContext): DataError {
  const table = shape.table ?? c.table;
  switch (shape.kind) {
    case 'unique':
      return pgError(409, '23505', `duplicate key value violates unique constraint "${shape.constraint ?? `${table}_key`}"`);
    case 'foreign_key': {
      if (c.command === 'delete') {
        const blocking = blockingChild(c.schema, c.table);
        const fkName = blocking?.fk.name ?? `${c.table}_fkey`;
        const child = blocking?.child ?? c.table;
        return pgError(409, '23503', `update or delete on table "${c.table}" violates foreign key constraint "${fkName}" on table "${child}"`);
      }
      const fk = firstForeignKey(c.schema.tables[c.table]?.foreignKeys ?? [], c.columns);
      return pgError(409, '23503', `insert or update on table "${c.table}" violates foreign key constraint "${fk?.name ?? `${c.table}_fkey`}"`);
    }
    case 'check':
      return pgError(400, '23514', `new row for relation "${c.table}" violates check constraint "${shape.constraint ?? 'check'}"`);
    case 'not_null':
      if (shape.table === POLICY_GUARD_TABLE) {
        return pgError(409, '23505', `duplicate key value violates unique constraint "${c.uniqueGuard ?? `${c.table}_key`}"`);
      }
      return pgError(400, '23502', `null value in column "${shape.column ?? '?'}" of relation "${table}" violates not-null constraint`);
    case 'policy':
      return rlsViolation(c.principal, c.table);
    case 'too_big':
      dataLog('statement refused', { table: c.table, command: c.command, kind: 'too_big' });
      return parseError('The request is too large for one statement');
    case 'unavailable':
      return unavailable();
    default:
      dataLog('statement failed', { table: c.table, command: c.command, kind: 'other' });
      return unavailable();
  }
}

// ===== Responses =====

export function errorBody(e: DataError): PostgrestErrorBody {
  return { code: e.body.code, details: e.body.details ?? null, hint: e.body.hint ?? null, message: e.body.message };
}

export function errorResponse(e: DataError, headers?: Record<string, string>): Response {
  const extra: Record<string, string> = { 'Content-Type': JSON_CONTENT_TYPE, ...(headers ?? {}) };
  if (e.body.code === 'PGRST429') extra['Retry-After'] = '60';
  return new Response(JSON.stringify(errorBody(e)), { status: e.status, headers: extra });
}

/**
 * The 503 answer of the surface a path belongs to: /auth/v1 `unexpected_failure`, /rest/v1 `PGRST000`,
 * /storage/v1 `Unavailable`, /functions/v1 `{"error":"Temporarily unavailable"}`, /realtime/v1 no body (§4.14).
 */
export function surfaceUnavailable(pathname: string): Response {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 503, headers: { 'Content-Type': JSON_CONTENT_TYPE } });
  const p = pathname.endsWith('/') ? pathname : `${pathname}/`;
  if (p.startsWith(AUTH_PREFIX)) {
    const msg = 'Temporary failure, please retry';
    return new Response(JSON.stringify({ code: 'unexpected_failure', error_code: 'unexpected_failure', msg, message: msg }), {
      status: 503,
      headers: { 'Content-Type': JSON_CONTENT_TYPE, 'X-Supabase-Api-Version': SUPABASE_API_VERSION },
    });
  }
  if (p.startsWith(REST_PREFIX)) return json({ code: 'PGRST000', details: null, hint: null, message: 'Database temporarily unavailable' });
  if (p.startsWith(STORAGE_PREFIX)) return json({ statusCode: '503', error: 'Unavailable', message: 'Temporarily unavailable' });
  if (p.startsWith(FUNCTIONS_PREFIX)) return json({ error: 'Temporarily unavailable' });
  if (p.startsWith(REALTIME_PREFIX)) return new Response(null, { status: 503 });
  return new Response(null, { status: 503 });
}
