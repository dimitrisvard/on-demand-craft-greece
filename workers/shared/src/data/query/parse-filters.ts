// Parser of filters, or= and the modifiers (PHASE7_SPEC.md §4.4.3, §4.4.4).
//
//   <column>=[not.]<op>.<value>                     several parameters on one column are ANDed
//   or=(<column>.[not.]<op>.<value>,…)              one top-level or; no nested and()/or()
//   order=c[.asc|.desc][.nullsfirst|.nullslast],…
//   limit=n, offset=n                               non-negative integers
//
// Refused with 400 PGRST100: and=, nested logic, cd, sl, sr, nxl, nxr, adj, the fts family, match, imatch,
// isdistinct, like(any)/like(all), unknown operators.

import { parseError } from '../errors';
import type { Condition, FilterOp, Logic, OrderTerm } from '../types';
import { isIdentifier, isQuoted, splitTopLevel, unquote } from './ast';

const OPS: ReadonlySet<string> = new Set<FilterOp>(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'cs', 'ov']);

function filterError(raw: string, details: string): never {
  throw parseError(`"failed to parse filter (${raw})"`, details);
}

/** `(a,"b,c",1)` → ['a', 'b,c', '1']; `()` → []. */
export function parseInList(raw: string, context: string): string[] {
  if (!raw.startsWith('(') || !raw.endsWith(')')) filterError(context, 'in. expects a parenthesised list');
  const inner = raw.slice(1, -1);
  if (inner === '') return [];
  const parts = splitTopLevel(inner);
  if (parts === null) filterError(context, 'unbalanced quotes or parentheses in the list');
  return parts.map((p) => (isQuoted(p) ? unquote(p) : p));
}

/** `[not.]<op>.<value>` of one column. */
export function parseCondition(column: string, raw: string, context = `${column}=${raw}`): Condition {
  let rest = raw;
  let negate = false;
  if (rest.startsWith('not.')) {
    negate = true;
    rest = rest.slice(4);
  }
  const dot = rest.indexOf('.');
  if (dot === -1) filterError(context, 'expected <operator>.<value>');
  const op = rest.slice(0, dot);
  const value = rest.slice(dot + 1);
  if (!OPS.has(op)) filterError(context, `unsupported operator "${op}"`);
  if (op === 'in') return { kind: 'cond', column, op: 'in', negate, value: parseInList(value, context) };
  return { kind: 'cond', column, op: op as FilterOp, negate, value };
}

/** `(<term>,…)` of an or= parameter; a term is `<column>.[not.]<op>.<value>`. */
export function parseOr(raw: string): Logic {
  const context = `or=${raw}`;
  if (!raw.startsWith('(') || !raw.endsWith(')')) filterError(context, 'or= expects a parenthesised list');
  const terms = splitTopLevel(raw.slice(1, -1));
  if (terms === null) filterError(context, 'unbalanced quotes or parentheses');
  const items: Condition[] = [];
  for (const term of terms) {
    if (/^(not\.)?(and|or)\(/.test(term)) filterError(context, 'nested and()/or() is not supported');
    const dot = term.indexOf('.');
    if (dot <= 0) filterError(context, `unexpected term "${term}"`);
    const column = term.slice(0, dot);
    if (!isIdentifier(column)) filterError(context, `unexpected term "${term}"`);
    const cond = parseCondition(column, term.slice(dot + 1), context);
    if (cond.op !== 'in' && typeof cond.value === 'string' && isQuoted(cond.value)) {
      items.push({ ...cond, value: unquote(cond.value) });
    } else items.push(cond);
  }
  if (items.length === 0) filterError(context, 'empty or=()');
  return { kind: 'or', items };
}

/** `order=` value. Embedded orders (`rel(col)`) are refused. */
export function parseOrder(raw: string): OrderTerm[] {
  const parts = splitTopLevel(raw);
  if (parts === null) throw parseError(`"failed to parse order (${raw})"`, 'unbalanced quotes or parentheses');
  return parts.map((part) => {
    const segs = part.split('.');
    const column = isQuoted(segs[0]) ? unquote(segs[0]) : segs[0];
    if (column === '' || (!isQuoted(segs[0]) && !isIdentifier(column))) {
      throw parseError(`"failed to parse order (${raw})"`, `unexpected "${part}"`);
    }
    let desc = false;
    let nulls: 'first' | 'last' | null = null;
    for (const seg of segs.slice(1)) {
      if (seg === 'asc') desc = false;
      else if (seg === 'desc') desc = true;
      else if (seg === 'nullsfirst') nulls = 'first';
      else if (seg === 'nullslast') nulls = 'last';
      else throw parseError(`"failed to parse order (${raw})"`, `unexpected "${seg}"`);
    }
    if (segs.length > 3) throw parseError(`"failed to parse order (${raw})"`, `unexpected "${part}"`);
    return { column, desc, nulls };
  });
}

/** limit= and offset=: non-negative integers. */
export function parseNonNegative(name: string, raw: string): number {
  if (!/^\d{1,15}$/.test(raw)) throw parseError(`"failed to parse ${name} (${raw})"`, `${name} must be a non-negative integer`);
  return Number(raw);
}

/** `columns="a","b"` or `columns=a,b`. */
export function parseColumnList(name: string, raw: string): string[] {
  const parts = splitTopLevel(raw);
  if (parts === null || parts.length === 0) throw parseError(`"failed to parse ${name} (${raw})"`, 'expected a list of columns');
  return parts.map((p) => {
    const c = isQuoted(p) ? unquote(p) : p.trim();
    if (c === '') throw parseError(`"failed to parse ${name} (${raw})"`, 'empty column name');
    return c;
  });
}
