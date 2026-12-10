// The Db calls of src/db/repos/** name only tables and columns of the generated schema
// (workers/shared/src/data/schema.generated.ts), the tables the data plane serves. A source scan reads every
// db.select / db.insert / db.update call of a repo file and checks:
//   - the table is a string literal and a table or view of the schema;
//   - every column of a select list (`columns`) and of a `returning` list (string literal or a module-level string
//     constant; embeds name a table of the schema, and their columns are checked against it);
//   - every filter column (inline tuples; for a filters variable, the tuples written in the same function before the
//     call), every order column and every on_conflict column; an on_conflict list resolves to a unique key of the
//     table, as the upsert path resolves it (else 42P10);
//   - the keys of an inline row or patch object (spread members and non-literal rows are left to the call's types).
// MemoryDb (T1) projects and filters on whatever columns it is given, so a column the table does not have passes
// every other T1 test and answers 400 42703 in workerd. A call this scan cannot read (a computed table, column list
// or option) fails the test, so no call goes unchecked.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseSelect } from '../../../shared/src/data/query/parse-select';
import { SCHEMA } from '../../../shared/src/data/schema.generated';
import type { SelectItem, TableMeta } from '../../../shared/src/data/types';
import { uniqueKeysOf } from '../../../shared/src/data/write/upsert';

const REPOS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/db/repos');

const OPTION_KEYS: Readonly<Record<'select' | 'insert' | 'update', ReadonlySet<string>>> = {
  select: new Set(['columns', 'filters', 'order', 'limit']),
  insert: new Set(['onConflict', 'ignoreDuplicates', 'returning']),
  update: new Set(['filters', 'returning']),
};

const FILTER_OPS = 'eq|gte|lt|in|ov|cs|ilike|is';

interface DbCall {
  file: string;
  line: number;
  method: 'select' | 'insert' | 'update';
  table: string;
}

interface ScanResult {
  calls: DbCall[];
  errors: string[];
}

/** The source with comments replaced by spaces (string and template literals kept), so offsets stay the same. */
function stripComments(src: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < src.length) out += src[++i];
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
    } else if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      if (i < src.length) out += '\n';
    } else if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Index of the bracket that closes the one at `open` ('(', '[', '{' or '<'), skipping string literals. */
function closeOf(text: string, open: number): number {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>' };
  const opener = text[open];
  const closer = pairs[opener];
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === opener) depth++;
    else if (ch === closer && !(closer === '>' && text[i - 1] === '=') && --depth === 0) return i;
  }
  return -1;
}

/**
 * Top-level comma-separated parts of a bracket body: commas inside brackets, strings or type arguments
 * (`Record<string, unknown>`: a '<' right after an identifier) do not split.
 */
function topLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let angle = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === '<' && /\w/.test(body[i - 1] ?? '')) angle++;
    else if (ch === '>' && angle > 0 && body[i - 1] !== '=') angle--;
    else if (ch === ',' && depth === 0 && angle === 0) {
      parts.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = body.slice(start).trim();
  if (last) parts.push(last);
  return parts;
}

const isArrayLiteral = (text: string) => text.startsWith('[') && closeOf(text, 0) === text.length - 1;

/** Properties of an object literal `{ … }`: key -> value text (shorthand `key` -> 'key'), or null if not a literal. */
function objectProps(text: string): Map<string, string> | null {
  const t = text.trim();
  if (!t.startsWith('{') || closeOf(t, 0) !== t.length - 1) return null;
  const props = new Map<string, string>();
  for (const part of topLevel(t.slice(1, -1))) {
    if (part.startsWith('...')) continue;
    const m = /^([A-Za-z_]\w*|'[^']*')\s*(?::\s*([\s\S]*))?$/.exec(part);
    if (!m) return null;
    props.set(m[1].replace(/^'|'$/g, ''), m[2] === undefined ? m[1] : m[2].trim());
  }
  return props;
}

/** Module-level string constants of a file (`const NAME = '…';`, also wrapped onto the next line). */
function stringConstants(src: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of src.matchAll(/\bconst\s+([A-Za-z_]\w*)\s*(?::\s*string\s*)?=\s*'([^'\\]*)'\s*;/g)) out.set(m[1], m[2]);
  return out;
}

/** Text of a string-literal or constant value, or null when it is neither. */
function stringValue(value: string, constants: ReadonlyMap<string, string>): string | null {
  const lit = /^'([^'\\]*)'$/.exec(value.trim());
  if (lit) return lit[1];
  return constants.get(value.trim()) ?? null;
}

const lineOf = (src: string, index: number) => src.slice(0, index).split('\n').length;

function columnNames(meta: TableMeta): Set<string> {
  return new Set(meta.columns.map((c) => c.name));
}

/** Errors of one select list against a table (embeds against the table they name). */
function checkSelectList(list: string, meta: TableMeta, where: string): string[] {
  let items: SelectItem[];
  try {
    items = parseSelect(list);
  } catch (e) {
    return [`${where}: select list '${list}' does not parse (${(e as Error).message})`];
  }
  const errors: string[] = [];
  const visit = (its: readonly SelectItem[], m: TableMeta) => {
    const cols = columnNames(m);
    for (const it of its) {
      if (it.kind === 'column' && !cols.has(it.name)) errors.push(`${where}: ${m.name}.${it.name} is not a column (42703)`);
      if (it.kind === 'embed') {
        const rel = SCHEMA.tables[it.relation];
        if (!rel) errors.push(`${where}: embedded ${it.relation} is not a table`);
        else visit(it.items, rel);
      }
    }
  };
  visit(items, meta);
  return errors;
}

/** Literal filter tuples `['col', 'op', …]` of a text. */
function filterColumns(text: string): string[] {
  return [...text.matchAll(new RegExp(`\\[\\s*'([^']*)'\\s*,\\s*'(?:${FILTER_OPS})'\\s*,`, 'g'))].map((m) => m[1]);
}

/** Scans one repo source; `file` names it in the messages. */
function scanRepoSource(file: string, source: string): ScanResult {
  const src = stripComments(source);
  const constants = stringConstants(src);
  const calls: DbCall[] = [];
  const errors: string[] = [];
  let previousEnd = 0;

  for (const m of src.matchAll(/\.(select|insert|update)\s*(?=[<(])/g)) {
    const at = m.index ?? 0;
    const line = lineOf(src, at);
    const where = `${file}:${line}`;
    const receiver = /(?:\bthis\.)?\b(\w+)$/.exec(src.slice(Math.max(0, at - 40), at));
    if (!receiver || receiver[1] !== 'db') {
      errors.push(`${where}: .${m[1]}() on a receiver other than db is not read by this scan`);
      continue;
    }
    const method = m[1] as DbCall['method'];
    let i = at + m[0].length;
    if (src[i] === '<') {
      const close = closeOf(src, i);
      if (close === -1) {
        errors.push(`${where}: unbalanced type arguments`);
        continue;
      }
      i = close + 1;
      while (/\s/.test(src[i])) i++;
    }
    if (src[i] !== '(') {
      errors.push(`${where}: db.${method} is not called directly`);
      continue;
    }
    const end = closeOf(src, i);
    if (end === -1) {
      errors.push(`${where}: unbalanced call`);
      continue;
    }
    const args = topLevel(src.slice(i + 1, end));
    const tableLit = /^'([a-z_][a-z0-9_]*)'$/.exec(args[0] ?? '');
    if (!tableLit) {
      errors.push(`${where}: the table of db.${method} is not a string literal`);
      continue;
    }
    const table = tableLit[1];
    const meta = SCHEMA.tables[table];
    calls.push({ file, line, method, table });
    if (!meta) {
      errors.push(`${where}: ${table} is not a table of the schema`);
      continue;
    }
    const cols = columnNames(meta);
    const need = (col: string, what: string) => {
      if (!cols.has(col)) errors.push(`${where}: ${what} ${table}.${col} is not a column (42703)`);
    };

    // rows / patch: inline object literals only
    if (method !== 'select') {
      const rowsText = (args[1] ?? '').trim();
      const objects = isArrayLiteral(rowsText) ? topLevel(rowsText.slice(1, -1)) : [rowsText];
      for (const o of objects) {
        const props = objectProps(o);
        if (props) for (const key of props.keys()) need(key, method === 'insert' ? 'inserted column' : 'patched column');
      }
    }

    const optionsText = args[method === 'select' ? 1 : 2];
    if (optionsText !== undefined) {
      const options = objectProps(optionsText);
      if (!options) {
        errors.push(`${where}: the options of db.${method} are not an object literal`);
        previousEnd = end;
        continue;
      }
      for (const [key, value] of options) {
        if (!OPTION_KEYS[method].has(key)) {
          errors.push(`${where}: option ${key} is not read by this scan`);
          continue;
        }
        if (key === 'columns' || (key === 'returning' && value !== 'true' && value !== 'false')) {
          const list = stringValue(value, constants);
          if (list === null) errors.push(`${where}: ${key} is neither a string literal nor a module string constant`);
          else errors.push(...checkSelectList(list, meta, `${where} ${key}`));
        } else if (key === 'filters') {
          if (isArrayLiteral(value)) {
            for (const item of topLevel(value.slice(1, -1))) {
              if (filterColumns(item).length === 0) errors.push(`${where}: filter ${item} is not a literal ['column', 'op', value] tuple`);
            }
            for (const col of filterColumns(value)) need(col, 'filter column');
          } else if (/^[A-Za-z_]\w*$/.test(value)) {
            // a filters variable: the tuples written in the same function before the call
            const fnStart = Math.max(...['\nexport async function ', '\nexport function ', '\nasync function ', '\nfunction ', '\n  async '].map((s) => src.lastIndexOf(s, at)));
            const scope = src.slice(Math.max(fnStart, previousEnd), at);
            const found = filterColumns(scope);
            if (found.length === 0) errors.push(`${where}: no filter tuple found for the filters variable ${value}`);
            for (const col of found) need(col, 'filter column');
          } else {
            errors.push(`${where}: filters is neither an array literal nor a variable`);
          }
        } else if (key === 'order') {
          if (!isArrayLiteral(value)) {
            errors.push(`${where}: order is not an array literal`);
            continue;
          }
          for (const item of topLevel(value.slice(1, -1))) {
            const c = /column:\s*'([^']*)'/.exec(item);
            if (!c) errors.push(`${where}: order item ${item} has no literal column`);
            else need(c[1], 'order column');
          }
        } else if (key === 'onConflict') {
          if (!isArrayLiteral(value)) {
            errors.push(`${where}: onConflict is not an array literal`);
            continue;
          }
          const target = topLevel(value.slice(1, -1)).map((x) => /^'([^']*)'$/.exec(x)?.[1] ?? null);
          if (target.some((x) => x === null)) {
            errors.push(`${where}: onConflict holds a non-literal column`);
            continue;
          }
          const want = target as string[];
          for (const col of want) need(col, 'on_conflict column');
          const keys = uniqueKeysOf(SCHEMA, meta).filter((k) => !k.expression && !k.nullVariantOf);
          const alias = meta.conflictAliases[want.join(',')];
          const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((c) => b.includes(c));
          if (!keys.some((k) => same(k.columns, want) || (alias !== undefined && same(k.columns, alias)))) errors.push(`${where}: on_conflict (${want.join(',')}) matches no unique key of ${table} (42P10)`);
        }
      }
    }
    previousEnd = end;
  }
  return { calls, errors };
}

function scanRepos(): ScanResult & { files: string[] } {
  const files = readdirSync(REPOS_DIR).filter((f) => f.endsWith('.ts')).sort();
  const out: ScanResult & { files: string[] } = { calls: [], errors: [], files };
  for (const f of files) {
    const r = scanRepoSource(`src/db/repos/${f}`, readFileSync(path.join(REPOS_DIR, f), 'utf8'));
    out.calls.push(...r.calls);
    out.errors.push(...r.errors);
  }
  return out;
}

describe('Db calls of src/db/repos against the generated schema', () => {
  it('every table, select list, returning list, filter, order and on_conflict column of a repo call exists', () => {
    const { calls, errors, files } = scanRepos();
    expect(errors).toEqual([]);
    // the scan reads every repo file that has Db calls, and stock.ts's low-stock read in particular
    const withCalls = files.filter((f) => /\bdb\.(select|insert|update)\b/.test(readFileSync(path.join(REPOS_DIR, f), 'utf8'))).map((f) => `src/db/repos/${f}`);
    expect([...new Set(calls.map((c) => c.file))].sort()).toEqual(withCalls);
    expect(calls.length).toBeGreaterThanOrEqual(50);
    expect(calls).toContainEqual(expect.objectContaining({ file: 'src/db/repos/stock.ts', method: 'select', table: 'low_stock_alerts' }));
  });

  it('the scan reports a select list column the table does not have (42703)', () => {
    const src = [
      "const ALERT_COLUMNS = 'material_id,current_stock,threshold,base_unit,resolved';",
      'export async function f(db: Db, ids: string[]) {',
      "  return db.select<Row>('low_stock_alerts', { columns: ALERT_COLUMNS, filters: [['material_id', 'in', ids]], limit: 200 });",
      '}',
    ].join('\n');
    expect(scanRepoSource('fixture.ts', src).errors).toEqual([
      'fixture.ts:3 columns: low_stock_alerts.base_unit is not a column (42703)',
      'fixture.ts:3 columns: low_stock_alerts.resolved is not a column (42703)',
    ]);
  });

  it('the scan reports filter, order, returning, patch and on_conflict columns, and on_conflict without a unique key', () => {
    const src = [
      'export async function g(db: Db, id: string) {',
      "  const filters: Filter[] = [['resolved', 'eq', false]];",
      "  await db.select('low_stock_alerts', { filters, order: [{ column: 'updated_at' }] });",
      "  await db.update('low_stock_alerts', { resolved: true }, { filters: [['id', 'eq', id]], returning: 'id,alert_sent' });",
      "  await db.insert('low_stock_alerts', [{ material_id: id, base_unit: 'm2' }], { onConflict: ['material_id'], ignoreDuplicates: true });",
      '}',
    ].join('\n');
    expect(scanRepoSource('fixture.ts', src).errors).toEqual([
      'fixture.ts:3: filter column low_stock_alerts.resolved is not a column (42703)',
      'fixture.ts:3: order column low_stock_alerts.updated_at is not a column (42703)',
      'fixture.ts:4: patched column low_stock_alerts.resolved is not a column (42703)',
      'fixture.ts:4 returning: low_stock_alerts.alert_sent is not a column (42703)',
      'fixture.ts:5: inserted column low_stock_alerts.base_unit is not a column (42703)',
      'fixture.ts:5: on_conflict (material_id) matches no unique key of low_stock_alerts (42P10)',
    ]);
  });

  it('a call the scan cannot read fails instead of passing unchecked', () => {
    const src = [
      'export async function h(db: Db, table: string, cols: string) {',
      '  await db.select(table, {});',
      "  await db.select('materials', { columns: cols });",
      "  await db.select('materials', options);",
      "  await db.select('no_such_table', {});",
      '}',
    ].join('\n');
    expect(scanRepoSource('fixture.ts', src).errors).toEqual([
      'fixture.ts:2: the table of db.select is not a string literal',
      'fixture.ts:3: columns is neither a string literal nor a module string constant',
      'fixture.ts:4: the options of db.select are not an object literal',
      'fixture.ts:5: no_such_table is not a table of the schema',
    ]);
  });
});
