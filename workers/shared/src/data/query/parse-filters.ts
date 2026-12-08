// Parser of filters, or= and the modifiers (PHASE7_SPEC.md §4.4.3, §4.4.4).
//
//   <column>=[not.]<op>.<value>                     several parameters on one column are ANDed
//   or=(<column>.[not.]<op>.<value>,…)              one top-level or; no nested and()/or()
//   order=c[.asc|.desc][.nullsfirst|.nullslast],…
//   limit=n, offset=n                               non-negative integers
//
// or= terms and in.() lists follow PostgREST's list grammar (ast.ts scanners): a value is quoted only when it
// begins with `"` and its closing quote is followed by `,` or `)`; a `{…}` value in an or= term is read whole;
// any other value runs to the next `,` or `)`. Nested and()/or() is recognised only at the start of a term.
//
// Refused with 400 PGRST100: and=, nested logic, cd, sl, sr, nxl, nxr, adj, the fts family, match, imatch,
// isdistinct, like(any)/like(all), unknown operators.

import { parseError } from '../errors';
import type { Condition, FilterOp, Logic, OrderTerm } from '../types';
import { isIdentifier, isQuoted, scanBraced, scanPlain, scanQuoted, splitTopLevel, unquote } from './ast';

const OPS: ReadonlySet<string> = new Set<FilterOp>(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'cs', 'ov']);

function filterError(raw: string, details: string): never {
  throw parseError(`"failed to parse filter (${raw})"`, details);
}

/** The elements of the in.() list that opens at `text[pos]`, and the index just after its `)`. */
function scanInList(text: string, pos: number, context: string): { values: string[]; end: number } {
  if (text[pos] !== '(') filterError(context, 'in. expects a parenthesised list');
  let i = pos + 1;
  if (text[i] === ')') return { values: [], end: i + 1 };
  const values: string[] = [];
  for (;;) {
    const element = scanQuoted(text, i) ?? scanPlain(text, i);
    values.push(element.value);
    i = element.end;
    if (text[i] === ')') return { values, end: i + 1 };
    if (text[i] !== ',') filterError(context, 'in. expects a closing )');
    i++;
  }
}

/** `(a,"b,c",1)` → ['a', 'b,c', '1']; `()` → []; `(a"b,c(d)` → ['a"b', 'c(d']. */
export function parseInList(raw: string, context: string): string[] {
  const { values, end } = scanInList(raw, 0, context);
  if (end !== raw.length) filterError(context, 'unexpected text after the in.() list');
  return values;
}

/** `[not.]<op>.` at `text[pos]`: the negation, the operator and the index where its value starts. */
function readOperator(text: string, pos: number, context: string): { negate: boolean; op: FilterOp; at: number } {
  let i = pos;
  let negate = false;
  if (text.startsWith('not.', i)) {
    negate = true;
    i += 4;
  }
  const dot = text.indexOf('.', i);
  if (dot === -1) filterError(context, 'expected <operator>.<value>');
  const op = text.slice(i, dot);
  if (!OPS.has(op)) filterError(context, `unsupported operator "${op}"`);
  return { negate, op: op as FilterOp, at: dot + 1 };
}

/** `[not.]<op>.<value>` of one column (a query parameter: the value is the rest of the text). */
export function parseCondition(column: string, raw: string, context = `${column}=${raw}`): Condition {
  const { negate, op, at } = readOperator(raw, 0, context);
  const value = raw.slice(at);
  if (op === 'in') return { kind: 'cond', column, op: 'in', negate, value: parseInList(value, context) };
  return { kind: 'cond', column, op, negate, value };
}

/** One or= term `<column>.[not.]<op>.<value>` at `raw[pos]`, and the index just after its value. */
function scanOrTerm(raw: string, pos: number, context: string): { cond: Condition; end: number } {
  if (/^(not\.)?(and|or)\(/.test(raw.slice(pos, pos + 8))) filterError(context, 'nested and()/or() is not supported');
  const dot = raw.indexOf('.', pos);
  const column = dot === -1 ? '' : raw.slice(pos, dot);
  if (!isIdentifier(column)) filterError(context, `unexpected term "${scanPlain(raw, pos).value}"`);
  const { negate, op, at } = readOperator(raw, dot + 1, context);
  if (op === 'in') {
    const { values, end } = scanInList(raw, at, context);
    return { cond: { kind: 'cond', column, op, negate, value: values }, end };
  }
  const v = scanQuoted(raw, at) ?? scanBraced(raw, at) ?? scanPlain(raw, at);
  return { cond: { kind: 'cond', column, op, negate, value: v.value }, end: v.end };
}

/** `(<term>,…)` of an or= parameter; each term is followed by `,` or the closing `)`, which ends the text. */
export function parseOr(raw: string): Logic {
  const context = `or=${raw}`;
  if (!raw.startsWith('(')) filterError(context, 'or= expects a parenthesised list');
  if (raw === '()') filterError(context, 'empty or=()');
  const items: Condition[] = [];
  let i = 1;
  for (;;) {
    const term = scanOrTerm(raw, i, context);
    items.push(term.cond);
    i = term.end;
    if (raw[i] === ',') {
      i++;
      continue;
    }
    if (raw[i] === ')' && i + 1 === raw.length) break;
    filterError(context, i >= raw.length ? 'or= expects a closing )' : `unexpected "${raw.slice(i)}" after a term`);
  }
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
