// SQL fragments with positional parameters, json_object chains within the D1 function-argument limit, and the
// builder's own D1 limit assertions (PHASE7_SPEC.md G7-7, F7-21).

import { D1_MAX_BOUND_PARAMS, D1_MAX_FUNCTION_ARGS, D1_MAX_JSON_OBJECT_PAIRS, D1_MAX_STATEMENT_BYTES } from '../constants';
import type { SqlStatement, SqlValue } from '../types';

/** A piece of SQL and the values of its `?` placeholders, in text order. */
export interface Frag { sql: string; params: SqlValue[] }

export function frag(sql: string, params: SqlValue[] = []): Frag {
  return { sql, params };
}

/** Concatenates fragments (and plain SQL strings) in text order. */
export function cat(...parts: Array<Frag | string>): Frag {
  let sql = '';
  const params: SqlValue[] = [];
  for (const p of parts) {
    if (typeof p === 'string') sql += p;
    else {
      sql += p.sql;
      params.push(...p.params);
    }
  }
  return { sql, params };
}

/** Joins fragments with a separator. */
export function join(parts: readonly Frag[], sep: string): Frag {
  const out: Array<Frag | string> = [];
  parts.forEach((p, i) => {
    if (i > 0) out.push(sep);
    out.push(p);
  });
  return cat(...out);
}

/** `"name"` with embedded quotes doubled. */
export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** `'text'` with embedded quotes doubled (only for trusted text: schema names, validated aliases, JSON paths). */
export function sqlString(text: string): string {
  return `'${text.replace(/'/g, "''")}'`;
}

/** `$."key"` JSON path of one object key; keys containing `"` or `\` have no path form here. */
export function jsonPathKey(key: string): string | null {
  if (/["\\]/.test(key)) return null;
  return `$."${key}"`;
}

/**
 * `json_object(k1, v1, …)` for any number of pairs: the first 63 pairs in json_object, the rest added by
 * json_insert chains of at most 63 pairs each, so every call stays within 127 arguments (G7-7). Keys are trusted
 * names (schema columns, validated aliases).
 */
export function jsonObject(pairs: ReadonlyArray<readonly [string, Frag]>): Frag {
  const first = pairs.slice(0, D1_MAX_JSON_OBJECT_PAIRS);
  let out = cat('json_object(', join(first.map(([k, v]) => cat(sqlString(k), ', ', v)), ', '), ')');
  for (let i = D1_MAX_JSON_OBJECT_PAIRS; i < pairs.length; i += D1_MAX_JSON_OBJECT_PAIRS) {
    const chunk = pairs.slice(i, i + D1_MAX_JSON_OBJECT_PAIRS);
    out = cat('json_insert(', out, ', ', join(chunk.map(([k, v]) => cat(sqlString(`$."${k}"`), ', ', v)), ', '), ')');
  }
  return out;
}

export class SqlLimitError extends Error {
  readonly limit: 'params' | 'bytes' | 'function_args';
  constructor(limit: 'params' | 'bytes' | 'function_args', message: string) {
    super(message);
    this.limit = limit;
  }
}

/**
 * The largest number of arguments of any function call in `sql` (string literals and quoted identifiers skipped).
 * A parenthesis right after an identifier opens a call; `IN (…)`, `EXISTS (…)`, `VALUES (…)` and plain grouping
 * parentheses are not calls.
 */
export function maxFunctionArgs(sql: string): number {
  const NOT_CALLS = new Set(['IN', 'EXISTS', 'VALUES', 'AS', 'ON', 'AND', 'OR', 'NOT', 'WHERE', 'SELECT', 'FROM', 'THEN', 'ELSE', 'WHEN', 'CASE', 'BY', 'SET', 'INTO', 'RETURNING', 'CONFLICT', 'USING', 'IS', 'WITH']);
  const stack: Array<{ call: boolean; args: number; empty: boolean }> = [];
  let max = 0;
  let i = 0;
  let lastWord = '';
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      const end = sql.indexOf(ch, i + 1);
      // A doubled quote continues the literal.
      let j = end;
      while (j !== -1 && sql[j + 1] === ch) j = sql.indexOf(ch, j + 2);
      i = j === -1 ? sql.length : j + 1;
      lastWord = ch === '"' ? 'IDENT' : '';
      if (stack.length) stack[stack.length - 1].empty = false;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < sql.length && /[A-Za-z0-9_]/.test(sql[j])) j++;
      lastWord = sql.slice(i, j);
      i = j;
      if (stack.length) stack[stack.length - 1].empty = false;
      continue;
    }
    if (ch === '(') {
      const call = lastWord !== '' && lastWord !== 'IDENT' && !NOT_CALLS.has(lastWord.toUpperCase());
      stack.push({ call, args: 1, empty: true });
      lastWord = '';
      i++;
      continue;
    }
    if (ch === ')') {
      const top = stack.pop();
      if (top?.call) max = Math.max(max, top.empty ? 0 : top.args);
      lastWord = '';
      i++;
      if (stack.length) stack[stack.length - 1].empty = false;
      continue;
    }
    if (ch === ',') {
      if (stack.length) stack[stack.length - 1].args++;
    } else if (!/\s/.test(ch)) {
      if (stack.length) stack[stack.length - 1].empty = false;
    }
    if (!/\s/.test(ch)) lastWord = '';
    i++;
  }
  return max;
}

/** Throws SqlLimitError when a statement breaks a D1 limit (G7-7, BA7-1): parameters, bytes, function arguments. */
export function assertD1Limits(stmt: SqlStatement): void {
  if (stmt.params.length > D1_MAX_BOUND_PARAMS) {
    throw new SqlLimitError('params', `statement binds ${stmt.params.length} parameters (max ${D1_MAX_BOUND_PARAMS})`);
  }
  const bytes = new TextEncoder().encode(stmt.sql).length;
  if (bytes > D1_MAX_STATEMENT_BYTES) throw new SqlLimitError('bytes', `statement has ${bytes} bytes (max ${D1_MAX_STATEMENT_BYTES})`);
  const args = maxFunctionArgs(stmt.sql);
  if (args > D1_MAX_FUNCTION_ARGS) throw new SqlLimitError('function_args', `a function call has ${args} arguments (max ${D1_MAX_FUNCTION_ARGS})`);
}

/** A statement from a fragment, checked against the D1 limits. */
export function statement(f: Frag): SqlStatement {
  const stmt = { sql: f.sql, params: [...f.params] };
  assertD1Limits(stmt);
  return stmt;
}
