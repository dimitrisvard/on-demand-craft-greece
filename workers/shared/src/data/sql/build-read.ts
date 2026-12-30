// SQL of reads: one json_object per row, filters, the policy predicate, count and the read cap
// (PHASE7_SPEC.md §4.4.2-§4.4.4, §4.6.4, F7-21, F7-29). Every value is bound, never interpolated.

import { CodecError, encodeValue, jsonExpr, parsePgArrayLiteral } from '../codec';
import { MAX_ROWS } from '../constants';
import { columnNotFound, parseError, permissionDenied, pgError, tableNotFound } from '../errors';
import { classesOf } from '../policy/classes';
import type { PolicyClass } from '../policy/classes';
import { compileRule } from '../policy/compile';
import { MASKS } from '../policy/masks';
import type { MaskSpec } from '../policy/masks';
import { partnerColumnSql } from '../policy/partner-columns';
import { RULES } from '../policy/rules';
import type { AuthContext, ColumnMeta, Condition, Logic, OrderTerm, SchemaMeta, SelectItem, SqlStatement, SqlValue, TableMeta } from '../types';
import { embedFrag } from './embed';
import { cat, frag, join, jsonObject, jsonPathKey, quoteIdent, sqlString, statement } from './json-expr';
import type { Frag } from './json-expr';
import { likeSql } from './like';
import { orderSql } from './order';

// ===== Build context =====

/** Per-request state shared by the read and write builders. */
export interface BuildContext {
  readonly schema: SchemaMeta;
  readonly ctx: AuthContext;
  readonly service: boolean;
  /** Counter for unique row aliases of embedded resources (t1, t2, …). */
  aliasCount: number;
  classesCache?: readonly PolicyClass[];
}

export function buildContext(schema: SchemaMeta, ctx: AuthContext): BuildContext {
  return { schema, ctx, service: ctx.principal.kind === 'service', aliasCount: 0 };
}

export function nextAlias(bc: BuildContext): string {
  bc.aliasCount += 1;
  return `t${bc.aliasCount}`;
}

/** Policy classes of the principal (computed once per request; never for the service principal). */
export function classes(bc: BuildContext): readonly PolicyClass[] {
  bc.classesCache ??= classesOf(bc.ctx);
  return bc.classesCache;
}

// ===== Schema lookups =====

export function tableMeta(schema: SchemaMeta, table: string): TableMeta {
  const meta = Object.prototype.hasOwnProperty.call(schema.tables, table) ? schema.tables[table] : undefined;
  if (!meta) throw tableNotFound(table);
  return meta;
}

export function findColumn(meta: TableMeta, name: string): ColumnMeta | undefined {
  return meta.columns.find((c) => c.name === name);
}

export function requireColumn(meta: TableMeta, name: string): ColumnMeta {
  const col = findColumn(meta, name);
  if (!col) throw columnNotFound(meta.name, name);
  return col;
}

// ===== Masks and policies (WP7-3 rules, applied here) =====

export function maskOf(bc: BuildContext, table: string, column: string): MaskSpec | undefined {
  if (bc.service) return undefined;
  const t = Object.prototype.hasOwnProperty.call(MASKS, table) ? MASKS[table] : undefined;
  return t && Object.prototype.hasOwnProperty.call(t, column) ? t[column] : undefined;
}

/**
 * The SQL that reads a column for this principal: what a partner reads instead of a customer's data, its mask expression
 * when masked (§4.6.3), else `alias."col"`.
 */
export function columnRef(bc: BuildContext, table: string, col: ColumnMeta, alias: string): string {
  const hidden = partnerColumnSql(table, col.name, bc.ctx, alias);
  if (hidden !== null) return `(${hidden})`;
  const mask = maskOf(bc, table, col.name);
  return mask ? `(${mask.expr(alias)})` : `${alias}.${quoteIdent(col.name)}`;
}

/** Server-exposure tables answer 42501 to every non-service principal before any SQL (§4.6.4). */
export function requireBrowser(bc: BuildContext, table: string): void {
  if (bc.service) return;
  const rules = Object.prototype.hasOwnProperty.call(RULES, table) ? RULES[table] : undefined;
  if (rules?.exposure !== 'browser') throw permissionDenied(bc.ctx.principal, `permission denied for table ${table}`);
}

export type PolicyPred = { kind: 'all' } | { kind: 'none' } | { kind: 'sql'; frag: Frag };

export function policy(bc: BuildContext, table: string, command: 'select' | 'insert' | 'update_using' | 'update_check' | 'delete', alias: string): PolicyPred {
  if (bc.service) return { kind: 'all' };
  const c = compileRule(table, command, bc.ctx, alias);
  if (c.kind === 'sql') return { kind: 'sql', frag: frag(c.sql, [...c.params]) };
  return c;
}

/** The predicate as a WHERE term: null for `all`, `0` for `none`. */
export function policyTerm(p: PolicyPred): Frag | null {
  if (p.kind === 'all') return null;
  if (p.kind === 'none') return frag('0');
  return cat('(', p.frag, ')');
}

/** `a AND b AND …` of the non-null terms, or null. */
export function andAll(terms: ReadonlyArray<Frag | null | undefined>): Frag | null {
  const present = terms.filter((t): t is Frag => !!t);
  if (present.length === 0) return null;
  return join(present, ' AND ');
}

// ===== Values =====

export function codecFailure(e: unknown): never {
  if (e instanceof CodecError) throw pgError(400, e.code, e.message);
  throw e;
}

/** Encodes one value for a column; CodecError → DataError 400 with its code. */
export function encodeOrFail(col: ColumnMeta, v: unknown): SqlValue {
  try {
    return encodeValue(col, v);
  } catch (e) {
    return codecFailure(e);
  }
}

/** A filter value (text from the query string) in the stored form of its column: no rounding, no length limit. */
export function encodeFilterValue(col: ColumnMeta, text: string): SqlValue {
  const fcol: ColumnMeta = { ...col, maxLength: undefined, scale: undefined, precision: undefined };
  if (col.kind === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw pgError(400, '22P02', 'invalid input syntax for type json', `Token "${text.slice(0, 40)}" is invalid.`);
    }
    return encodeOrFail(fcol, parsed);
  }
  if ((col.kind === 'text_array' || col.kind === 'int_array' || col.kind === 'uuid_array') && text.trim().startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw pgError(400, '22P02', `malformed array literal: "${text}"`);
    }
    return encodeOrFail(fcol, parsed);
  }
  return encodeOrFail(fcol, text);
}

// ===== Filters (§4.4.3) =====

const COMPARE: Readonly<Record<string, string>> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
const TEXT_STORED = new Set(['text', 'enum', 'uuid', 'date', 'time', 'timestamptz']);
const ARRAY_KINDS = new Set(['text_array', 'int_array', 'uuid_array']);

/** `CASE <ref> WHEN '<label 0>' THEN 0 … END`: the declaration position of an enum value (NULL for NULL). */
export function enumRank(col: ColumnMeta, ref: string): string {
  return `(CASE ${ref} ${(col.enumValues ?? []).map((v, i) => `WHEN ${sqlString(v)} THEN ${i}`).join(' ')} END)`;
}

function unsupported(op: string, table: string, col: ColumnMeta): never {
  throw parseError(`operator ${op} is not supported for column ${table}.${col.name}`, `column type ${col.pgType}`);
}

/** Elements of an array operand (`{a,b}` or a JSON array), encoded for the array column. */
function arrayOperand(col: ColumnMeta, raw: string): string {
  const text = raw.trim();
  if (text.startsWith('[')) return encodeFilterValue(col, text) as string;
  const items = parsePgArrayLiteral(text);
  if (items === null) throw pgError(400, '22P02', `malformed array literal: "${raw}"`);
  return encodeOrFail({ ...col, maxLength: undefined }, items) as string;
}

/**
 * True when every element of the bound array operand (`json_each(?) v`) is an element of `stored` (a json_each
 * source over the column). Membership is a positive inner EXISTS, so a NULL element of the stored array is
 * skipped instead of making the whole test NULL. For array columns an element equals another by value, and a
 * NULL operand element is never contained (Postgres arrays). For json columns the JSON types must agree as well
 * (integer and real count as one numeric type, so true is not 1 and false is not 0) and null matches null (jsonb).
 */
function everyElementIn(stored: string, json: boolean): string {
  const kind = (a: string) => `(CASE WHEN ${a}.type IN ('integer', 'real') THEN 'number' ELSE ${a}.type END)`;
  const match = json ? `${kind('e')} = ${kind('v')} AND e.value IS v.value` : 'e.value = v.value';
  return `NOT EXISTS (SELECT 1 FROM json_each(?) v WHERE NOT EXISTS (SELECT 1 FROM ${stored} e WHERE ${match}))`;
}

type JsonOperand = { kind: 'array'; items: unknown[] } | { kind: 'object'; value: Record<string, unknown> };

function jsonOperand(raw: string): JsonOperand {
  const text = raw.trim();
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) return { kind: 'array', items: parsed };
      if (parsed !== null && typeof parsed === 'object') return { kind: 'object', value: parsed as Record<string, unknown> };
    } catch {
      // not JSON: a Postgres array literal ({a,b}) is read as a JSON array of strings (§4.3.6)
    }
    const items = parsePgArrayLiteral(text);
    if (items !== null) return { kind: 'array', items };
  }
  throw parseError(`"failed to parse filter (cs.${raw})"`, 'cs expects an array literal, a JSON array or a JSON object');
}

/** Containment terms of a JSON object operand, one level per nested object (§4.4.3). */
function objectContainment(ref: string, value: Record<string, unknown>, path: string): Frag {
  const terms: Frag[] = [frag(path === '$' ? `json_type(${ref}) = 'object'` : `json_type(${ref}, ?) = 'object'`, path === '$' ? [] : [path])];
  for (const [key, v] of Object.entries(value)) {
    const step = jsonPathKey(key);
    if (step === null) throw parseError('"failed to parse filter (cs)"', 'object keys may not contain " or \\');
    const p = `${path}${step.slice(1)}`;
    if (v === null) terms.push(frag(`json_type(${ref}, ?) = 'null'`, [p]));
    else if (typeof v === 'boolean') terms.push(frag(`json_type(${ref}, ?) = '${v ? 'true' : 'false'}'`, [p]));
    else if (typeof v === 'number') terms.push(frag(`json_type(${ref}, ?) IN ('integer', 'real') AND json_extract(${ref}, ?) = ?`, [p, p, v]));
    else if (typeof v === 'string') terms.push(frag(`json_type(${ref}, ?) = 'text' AND json_extract(${ref}, ?) = ?`, [p, p, v]));
    else if (Array.isArray(v)) {
      if (v.some((x) => x !== null && typeof x === 'object')) throw parseError('"failed to parse filter (cs)"', 'arrays of objects are not supported in cs');
      // Parameters in text order: json_type's path, the operand (json_each(?) v), json_each's path.
      terms.push(frag(`json_type(${ref}, ?) = 'array' AND ${everyElementIn(`json_each(${ref}, ?)`, true)}`, [p, JSON.stringify(v), p]));
    } else terms.push(objectContainment(ref, v as Record<string, unknown>, p));
  }
  return join(terms, ' AND ');
}

function containsFrag(table: string, col: ColumnMeta, ref: string, raw: string): Frag {
  if (ARRAY_KINDS.has(col.kind)) {
    const arr = arrayOperand(col, raw);
    return frag(`CASE WHEN ${ref} IS NULL THEN NULL ELSE ${everyElementIn(`json_each(${ref})`, false)} END`, [arr]);
  }
  if (col.kind === 'json') {
    const operand = jsonOperand(raw);
    if (operand.kind === 'array') {
      if (operand.items.some((x) => x !== null && typeof x === 'object')) throw parseError('"failed to parse filter (cs)"', 'arrays of objects are not supported in cs');
      return frag(`CASE WHEN ${ref} IS NULL THEN NULL ELSE (json_type(${ref}) = 'array' AND ${everyElementIn(`json_each(${ref})`, true)}) END`, [
        JSON.stringify(operand.items),
      ]);
    }
    return cat(`CASE WHEN ${ref} IS NULL THEN NULL ELSE (`, objectContainment(ref, operand.value, '$'), ') END');
  }
  return unsupported('cs', table, col);
}

function overlapsFrag(table: string, col: ColumnMeta, ref: string, raw: string): Frag {
  if (!ARRAY_KINDS.has(col.kind)) return unsupported('ov', table, col);
  const arr = arrayOperand(col, raw);
  return frag(`CASE WHEN ${ref} IS NULL THEN NULL ELSE EXISTS (SELECT 1 FROM json_each(${ref}) e WHERE e.value IN (SELECT value FROM json_each(?))) END`, [arr]);
}

function stringValue(c: Condition): string {
  if (typeof c.value !== 'string') throw parseError(`"failed to parse filter (${c.op})"`, 'expected a single value');
  return c.value;
}

/** One condition over the row alias, negation included. */
export function conditionFrag(bc: BuildContext, table: string, c: Condition, alias: string): Frag {
  const meta = tableMeta(bc.schema, table);
  const col = requireColumn(meta, c.column);
  const ref = columnRef(bc, table, col, alias);
  let body: Frag;
  switch (c.op) {
    case 'eq':
    case 'neq':
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const v = encodeFilterValue(col, stringValue(c));
      if (col.kind === 'json' || ARRAY_KINDS.has(col.kind)) {
        if (c.op !== 'eq' && c.op !== 'neq') unsupported(c.op, table, col);
        body = frag(`json(${ref}) ${COMPARE[c.op]} json(?)`, [v]);
      } else if (col.kind === 'enum' && c.op !== 'eq' && c.op !== 'neq' && col.enumValues && col.enumValues.length > 0) {
        // Enums compare in the order of their labels, as Postgres does (the value encoded, so it is a label).
        body = frag(`${enumRank(col, ref)} ${COMPARE[c.op]} ?`, [col.enumValues.indexOf(String(v))]);
      } else body = frag(`${ref} ${COMPARE[c.op]} ?`, [v]);
      break;
    }
    case 'like':
    case 'ilike':
      if (!TEXT_STORED.has(col.kind)) unsupported(c.op, table, col);
      body = likeSql(ref, stringValue(c), c.op === 'ilike');
      break;
    case 'is': {
      const v = stringValue(c).toLowerCase();
      if (v === 'null') body = frag(`${ref} IS NULL`);
      else if (col.kind === 'bool' && (v === 'true' || v === 'false')) body = frag(`${ref} IS ${v === 'true' ? 1 : 0}`);
      else if (col.kind === 'bool' && v === 'unknown') body = frag(`${ref} IS NULL`);
      else throw parseError(`"failed to parse filter (is.${stringValue(c)})"`, 'is. expects null, true or false');
      break;
    }
    case 'in': {
      const values = typeof c.value === 'string' ? [c.value] : c.value;
      if (col.kind === 'json' || ARRAY_KINDS.has(col.kind)) unsupported('in', table, col);
      if (values.length === 0) {
        body = frag('0');
        break;
      }
      body = frag(`${ref} IN (SELECT value FROM json_each(?))`, [JSON.stringify(values.map((v) => encodeFilterValue(col, v)))]);
      break;
    }
    case 'cs':
      body = containsFrag(table, col, ref, stringValue(c));
      break;
    case 'ov':
      body = overlapsFrag(table, col, ref, stringValue(c));
      break;
    default:
      throw parseError(`"failed to parse filter (${String(c.op)})"`, 'unsupported operator');
  }
  return c.negate ? cat('NOT (', body, ')') : cat('(', body, ')');
}

export function logicFrag(bc: BuildContext, table: string, l: Condition | Logic, alias: string): Frag {
  if (l.kind === 'cond') return conditionFrag(bc, table, l, alias);
  if (l.items.length === 0) return frag(l.kind === 'or' ? '0' : '1');
  return cat('(', join(l.items.map((i) => logicFrag(bc, table, i, alias)), l.kind === 'or' ? ' OR ' : ' AND '), ')');
}

/** AND of every top-level filter, or null when there is none. */
export function whereFrag(bc: BuildContext, table: string, items: ReadonlyArray<Condition | Logic>, alias: string): Frag | null {
  return andAll(items.map((i) => logicFrag(bc, table, i, alias)));
}

// ===== Row JSON (F7-21) =====

/** `json_object(…)` of one row for the select list, embeds as correlated subqueries. */
export function rowJson(bc: BuildContext, table: string, items: readonly SelectItem[], alias: string, depth: number): Frag {
  const meta = tableMeta(bc.schema, table);
  const pairs: Array<readonly [string, Frag]> = [];
  for (const item of items) {
    if (item.kind === 'star') {
      for (const col of meta.columns) pairs.push([col.name, frag(jsonExpr(col, columnRef(bc, table, col, alias)))]);
    } else if (item.kind === 'column') {
      const col = requireColumn(meta, item.name);
      pairs.push([col.name, frag(jsonExpr(col, columnRef(bc, table, col, alias)))]);
    } else {
      pairs.push([item.alias ?? item.relation, embedFrag(bc, table, alias, item, depth + 1)]);
    }
  }
  return jsonObject(pairs);
}

/** `json_array(<pk columns>)` (or the rowid) of a row: the key that matches written rows to reads. */
export function keyExpr(meta: TableMeta, alias: string): string {
  if (meta.primaryKey.length === 0) return `json_array(${alias}.rowid)`;
  return `json_array(${meta.primaryKey.map((c) => `${alias}.${quoteIdent(c)}`).join(', ')})`;
}

// ===== Read statements (§4.4.4) =====

export interface ReadSpec {
  select: readonly SelectItem[];
  where: ReadonlyArray<Condition | Logic>;
  order: readonly OrderTerm[];
  limit: number | null;
  offset: number | null;
  count: boolean;
  /** Extra predicate over `t0` (post-write reads by key). */
  extra?: Frag | null;
  /** Adds the row key as column `k`. */
  withKey?: boolean;
  /** No MAX_ROWS cap (post-write reads return every written row). */
  uncapped?: boolean;
}

export interface ReadStatements { rows: SqlStatement; count: SqlStatement | null }

/** The row query (`j`, and `k` with withKey) and the count query of one read. */
export function buildRead(bc: BuildContext, table: string, spec: ReadSpec): ReadStatements {
  const meta = tableMeta(bc.schema, table);
  requireBrowser(bc, table);
  const alias = 't0';
  const pol = policyTerm(policy(bc, table, 'select', alias));
  const row = rowJson(bc, table, spec.select, alias, 0);
  const where = andAll([whereFrag(bc, table, spec.where, alias), spec.extra ?? null, pol]);
  const order = orderSql(bc, table, spec.order, alias);
  const limit = spec.uncapped ? null : Math.min(spec.limit ?? MAX_ROWS, MAX_ROWS);
  const from = `FROM ${quoteIdent(meta.name)} AS ${alias}`;
  const rows = statement(
    cat(
      'SELECT ',
      row,
      ' AS j',
      spec.withKey ? `, ${keyExpr(meta, alias)} AS k ` : ' ',
      from,
      where ? cat(' WHERE ', where) : '',
      order ? ` ORDER BY ${order}` : '',
      limit !== null ? ` LIMIT ${limit}` : spec.offset ? ' LIMIT -1' : '',
      spec.offset ? ` OFFSET ${spec.offset}` : '',
    ),
  );
  const count = spec.count ? statement(cat(`SELECT count(*) AS n ${from}`, where ? cat(' WHERE ', where) : '')) : null;
  return { rows, count };
}
