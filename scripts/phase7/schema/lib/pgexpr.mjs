// Mechanical translation of the live CHECK, partial-index and index-expression texts (as pg_get_constraintdef and
// pg_get_indexdef print them) into SQLite (PHASE7_SPEC.md §4.3.1):
//   x = ANY (ARRAY['a'::text, …])  -> "x" IN ('a', …)        x <> ALL (ARRAY[…]) -> "x" NOT IN (…)
//   casts (::text, ::numeric, ::<enum>, …) removed           (0)::numeric -> 0
//   true / false -> 1 / 0                                     char_length(x) -> length(x)
// Anything the translator does not recognise (an operator such as ~, a function it does not know, a cast to an
// unknown type) throws: nothing is dropped silently.
import { fail, qid, qstr } from './util.mjs';

const KNOWN_CAST_TYPES = new Set([
  'text', 'numeric', 'integer', 'bigint', 'smallint', 'boolean', 'uuid', 'date', 'jsonb', 'json', 'regclass',
  'character varying', 'timestamp with time zone', 'timestamp without time zone', 'time without time zone',
  'double precision', 'real',
]);
const MULTI_WORD_TYPES = [
  ['timestamp', 'with', 'time', 'zone'],
  ['timestamp', 'without', 'time', 'zone'],
  ['time', 'without', 'time', 'zone'],
  ['character', 'varying'],
  ['double', 'precision'],
];
const FUNCTIONS = { lower: 'lower', char_length: 'length', length: 'length' };
const COMPARISONS = new Set(['=', '<>', '!=', '<', '<=', '>', '>=']);

// ----- tokens -----------------------------------------------------------------------------------------------------

/** @returns {{t: string, v: string}[]} t: str | num | id | qid | op | punct */
export function tokenize(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "'") {
      let j = i + 1;
      let s = '';
      for (;;) {
        if (j >= text.length) fail(`unterminated string in ${JSON.stringify(text)}`);
        if (text[j] === "'") {
          if (text[j + 1] === "'") { s += "'"; j += 2; continue; }
          break;
        }
        s += text[j++];
      }
      out.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (c === '"') {
      const j = text.indexOf('"', i + 1);
      if (j < 0) fail(`unterminated identifier in ${JSON.stringify(text)}`);
      out.push({ t: 'qid', v: text.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    const num = /^\d+(\.\d+)?/.exec(text.slice(i));
    if (num) { out.push({ t: 'num', v: num[0] }); i += num[0].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(text.slice(i));
    if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
    const two = text.slice(i, i + 2);
    if (['::', '<=', '>=', '<>', '!=', '||'].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('=<>'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    if ('()[],.'.includes(c)) { out.push({ t: 'punct', v: c }); i++; continue; }
    if ('+-*/'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    fail(`unsupported character ${JSON.stringify(c)} in ${JSON.stringify(text)}`);
  }
  return out;
}

// ----- parser -----------------------------------------------------------------------------------------------------

class Parser {
  constructor(text) {
    this.text = text;
    this.toks = tokenize(text);
    this.i = 0;
  }
  peek(k = 0) { return this.toks[this.i + k]; }
  isKw(word, k = 0) { const t = this.peek(k); return !!t && t.t === 'id' && t.v.toLowerCase() === word; }
  isPunct(p, k = 0) { const t = this.peek(k); return !!t && t.t === 'punct' && t.v === p; }
  isOp(o, k = 0) { const t = this.peek(k); return !!t && t.t === 'op' && t.v === o; }
  next() { const t = this.toks[this.i++]; if (!t) fail(`unexpected end of ${JSON.stringify(this.text)}`); return t; }
  expectPunct(p) { const t = this.next(); if (t.t !== 'punct' || t.v !== p) fail(`expected ${p} in ${JSON.stringify(this.text)}`); }
  expectKw(w) { const t = this.next(); if (t.t !== 'id' || t.v.toLowerCase() !== w) fail(`expected ${w} in ${JSON.stringify(this.text)}`); }
  done() { return this.i >= this.toks.length; }

  parseOr() {
    let left = this.parseAnd();
    while (this.isKw('or')) { this.next(); left = { k: 'bin', op: 'OR', l: left, r: this.parseAnd() }; }
    return left;
  }
  parseAnd() {
    let left = this.parseNot();
    while (this.isKw('and')) { this.next(); left = { k: 'bin', op: 'AND', l: left, r: this.parseNot() }; }
    return left;
  }
  parseNot() {
    if (this.isKw('not')) { this.next(); return { k: 'not', e: this.parseNot() }; }
    return this.parseComparison();
  }
  parseComparison() {
    const left = this.parseConcat();
    const next = this.peek();
    if (next && next.t === 'id' && ['like', 'ilike', 'similar', 'between', 'in', 'not', 'isnull', 'notnull'].includes(next.v.toLowerCase())) {
      fail(`unsupported operator ${next.v} in ${JSON.stringify(this.text)}`);
    }
    if (this.isKw('is')) {
      this.next();
      let negate = false;
      if (this.isKw('not')) { this.next(); negate = true; }
      if (this.isKw('null')) { this.next(); return { k: 'isnull', e: left, negate }; }
      fail(`unsupported IS form in ${JSON.stringify(this.text)}`);
    }
    const t = this.peek();
    if (t && t.t === 'op' && COMPARISONS.has(t.v)) {
      this.next();
      const op = t.v === '!=' ? '<>' : t.v;
      if (this.isKw('any') || this.isKw('all')) {
        const quant = this.next().v.toLowerCase();
        if (!((quant === 'any' && op === '=') || (quant === 'all' && op === '<>'))) fail(`unsupported ${op} ${quant} in ${JSON.stringify(this.text)}`);
        this.expectPunct('(');
        const items = this.parseArrayLiteral();
        this.expectPunct(')');
        return { k: 'in', e: left, items, negate: quant === 'all' };
      }
      return { k: 'bin', op, l: left, r: this.parseConcat() };
    }
    return left;
  }
  parseArrayLiteral() {
    // ARRAY[e, …] possibly followed by a cast of the whole array (ARRAY[…]::text[])
    this.expectKw('array');
    this.expectPunct('[');
    const items = [];
    if (!this.isPunct(']')) {
      for (;;) {
        items.push(this.parseConcat());
        if (this.isPunct(',')) { this.next(); continue; }
        break;
      }
    }
    this.expectPunct(']');
    this.skipCasts();
    return items;
  }
  parseConcat() {
    let left = this.parseAdditive();
    while (this.isOp('||')) { this.next(); left = { k: 'bin', op: '||', l: left, r: this.parseAdditive() }; }
    return left;
  }
  parseAdditive() {
    let left = this.parsePrimaryWithCasts();
    while (this.isOp('+') || this.isOp('-') || this.isOp('*') || this.isOp('/')) {
      const op = this.next().v;
      left = { k: 'bin', op, l: left, r: this.parsePrimaryWithCasts() };
    }
    return left;
  }
  parsePrimaryWithCasts() {
    const e = this.parsePrimary();
    this.skipCasts();
    return e;
  }
  skipCasts() {
    while (this.isOp('::')) {
      this.next();
      this.readTypeName();
    }
  }
  readTypeName() {
    const first = this.next();
    if (first.t !== 'id' && first.t !== 'qid') fail(`expected a type name in ${JSON.stringify(this.text)}`);
    let name = first.v.toLowerCase();
    for (const words of MULTI_WORD_TYPES) {
      if (words[0] === name && words.slice(1).every((w, k) => this.isKw(w, k))) {
        for (let k = 1; k < words.length; k++) this.next();
        name = words.join(' ');
        break;
      }
    }
    if (this.isPunct('(')) { // typmod such as character varying(20) or numeric(10,2)
      this.next();
      while (!this.isPunct(')')) this.next();
      this.next();
    }
    let isArray = false;
    if (this.isPunct('[') && this.isPunct(']', 1)) { this.next(); this.next(); isArray = true; }
    if (!KNOWN_CAST_TYPES.has(name) && !(this.enums && this.enums.has(name))) fail(`cast to an unknown type ${name}${isArray ? '[]' : ''} in ${JSON.stringify(this.text)}`);
    return name;
  }
  parsePrimary() {
    const t = this.next();
    if (t.t === 'punct' && t.v === '(') {
      const e = this.parseOr();
      this.expectPunct(')');
      return { k: 'paren', e };
    }
    if (t.t === 'str') return { k: 'str', v: t.v };
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'op' && t.v === '-' && this.peek() && this.peek().t === 'num') return { k: 'num', v: `-${this.next().v}` };
    if (t.t === 'qid') return this.columnRef(t.v);
    if (t.t === 'id') {
      const w = t.v.toLowerCase();
      if (w === 'true') return { k: 'num', v: '1' };
      if (w === 'false') return { k: 'num', v: '0' };
      if (w === 'null') return { k: 'null' };
      if (this.isPunct('(')) {
        const fn = FUNCTIONS[w];
        if (!fn) fail(`unsupported function ${t.v} in ${JSON.stringify(this.text)}`);
        this.next();
        const args = [];
        if (!this.isPunct(')')) {
          for (;;) {
            args.push(this.parseConcat());
            if (this.isPunct(',')) { this.next(); continue; }
            break;
          }
        }
        this.expectPunct(')');
        return { k: 'call', fn, args };
      }
      if (['and', 'or', 'not', 'is', 'any', 'all', 'array', 'in', 'like', 'ilike', 'similar', 'between', 'case'].includes(w)) {
        fail(`unsupported keyword ${t.v} in ${JSON.stringify(this.text)}`);
      }
      return this.columnRef(t.v);
    }
    fail(`unsupported token ${JSON.stringify(t.v)} in ${JSON.stringify(this.text)}`);
  }
  columnRef(name) {
    // table.column -> column (expressions only ever reference the table they belong to)
    if (this.isPunct('.')) {
      this.next();
      const c = this.next();
      if (c.t !== 'id' && c.t !== 'qid') fail(`expected a column after . in ${JSON.stringify(this.text)}`);
      return { k: 'col', v: c.v };
    }
    return { k: 'col', v: name };
  }
}

// ----- rendering --------------------------------------------------------------------------------------------------

function render(node, top) {
  switch (node.k) {
    case 'paren': return render(node.e, top);
    case 'str': return qstr(node.v);
    case 'num': return node.v;
    case 'null': return 'NULL';
    case 'col': return qid(node.v);
    case 'call': return `${node.fn}(${node.args.map((a) => render(a, true)).join(', ')})`;
    case 'not': return `NOT ${render(node.e, false)}`;
    case 'isnull': return wrap(`${render(node.e, false)} IS ${node.negate ? 'NOT ' : ''}NULL`, top);
    case 'in': return wrap(`${render(node.e, false)} ${node.negate ? 'NOT ' : ''}IN (${node.items.map((a) => render(a, true)).join(', ')})`, top);
    case 'bin': return wrap(`${render(node.l, false)} ${node.op} ${render(node.r, false)}`, top);
    default: fail(`internal: unknown node ${node.k}`);
  }
}

function wrap(sql, top) {
  return top ? sql : `(${sql})`;
}

function parseExpression(text, enums) {
  const p = new Parser(text);
  p.enums = enums;
  const node = p.parseOr();
  if (!p.done()) fail(`unparsed rest ${JSON.stringify(p.toks.slice(p.i).map((t) => t.v).join(' '))} in ${JSON.stringify(text)}`);
  return node;
}

/** `CHECK (…)` as pg_get_constraintdef prints it -> SQLite boolean expression. */
export function translateCheck(definition, enums = new Set()) {
  const m = /^CHECK\s*\(([\s\S]*)\)\s*(NOT VALID)?$/.exec(definition.trim());
  if (!m) fail(`not a CHECK definition: ${JSON.stringify(definition)}`);
  if (m[2]) fail(`NOT VALID check constraints are not supported: ${JSON.stringify(definition)}`);
  return render(parseExpression(m[1], enums), true);
}

/** A WHERE predicate or a single index expression -> SQLite. */
export function translateExpression(text, enums = new Set()) {
  return render(parseExpression(text, enums), true);
}

/** Split at top-level commas (outside parentheses and strings). */
export function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let inStr = false;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      cur += c;
      if (c === "'") {
        if (text[i + 1] === "'") { cur += "'"; i++; } else inStr = false;
      }
      continue;
    }
    if (c === "'") { inStr = true; cur += c; continue; }
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** Index of the parenthesis that closes the one at `open`. */
function closingParen(text, open) {
  let depth = 0;
  let inStr = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === "'") { if (text[i + 1] === "'") i++; else inStr = false; }
      continue;
    }
    if (c === "'") { inStr = true; continue; }
    if (c === '(') depth++;
    if (c === ')') { depth--; if (depth === 0) return i; }
  }
  fail(`unbalanced parentheses in ${JSON.stringify(text)}`);
}

/**
 * `CREATE [UNIQUE] INDEX name ON public.t USING btree (a, b DESC, lower(c)) [WHERE (…)]` as pg_get_indexdef prints it.
 * @returns {{name: string, table: string, unique: boolean, method: string, keys: {sql: string, column: string|null, desc: boolean}[], where: string|null}}
 */
export function parseIndexDefinition(definition, enums = new Set()) {
  const m = /^CREATE (UNIQUE )?INDEX (\S+) ON (?:ONLY )?(?:public\.)?(\S+) USING (\w+) \(/.exec(definition);
  if (!m) fail(`unrecognised index definition ${JSON.stringify(definition)}`);
  const open = m[0].length - 1;
  const close = closingParen(definition, open);
  const inner = definition.slice(open + 1, close);
  let rest = definition.slice(close + 1).trim();
  let where = null;
  if (/^NULLS NOT DISTINCT/.test(rest)) fail(`NULLS NOT DISTINCT index needs a hand translation: ${JSON.stringify(definition)}`);
  if (/^INCLUDE/.test(rest)) fail(`INCLUDE columns are not supported: ${JSON.stringify(definition)}`);
  if (rest.startsWith('WHERE ')) {
    where = translateExpression(rest.slice(6), enums);
    rest = '';
  }
  if (rest) fail(`unparsed index suffix ${JSON.stringify(rest)} in ${JSON.stringify(definition)}`);
  const keys = splitTopLevel(inner).map((part) => {
    let text = part;
    let desc = false;
    const order = /\s+(ASC|DESC)(\s+NULLS\s+(FIRST|LAST))?$/i.exec(text);
    if (order) {
      if (order[2]) fail(`NULLS FIRST/LAST in an index key is not supported: ${JSON.stringify(definition)}`);
      desc = order[1].toUpperCase() === 'DESC';
      text = text.slice(0, order.index);
    }
    if (/\s(COLLATE|text_pattern_ops|varchar_pattern_ops)\b/i.test(text)) fail(`operator class or collation in an index key: ${JSON.stringify(definition)}`);
    const plain = /^"?([A-Za-z_][A-Za-z0-9_]*)"?$/.exec(text.trim());
    if (plain) return { sql: qid(plain[1]), column: plain[1], desc };
    return { sql: translateExpression(text, enums), column: null, desc };
  });
  return { name: m[2].replace(/^"|"$/g, ''), table: m[3].replace(/^"|"$/g, ''), unique: !!m[1], method: m[4], keys, where };
}

/** Column names an expression reads (for metadata of expression indexes). */
export function columnsOf(text) {
  const names = [];
  const toks = tokenize(text);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'qid' && !names.includes(t.v)) names.push(t.v);
  }
  return names;
}
