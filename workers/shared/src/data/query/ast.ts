// Request AST helpers of the PostgREST subset (PHASE7_SPEC.md §4.4): the parsed form of one /rest/v1 request.

import type { Condition, Logic, OrderTerm, SelectItem } from '../types';

/** What the request addresses after /rest/v1/. */
export type RestTarget = { kind: 'table'; table: string } | { kind: 'rpc'; fn: string } | { kind: 'root' } | { kind: 'invalid' };

/** The recognised tokens of the `Prefer` header (§4.4.5); others are ignored. */
export interface PreferOptions {
  returning: 'minimal' | 'representation';
  count: boolean;
  resolution: 'merge' | 'ignore' | null;
  missingDefault: boolean;
}

/** Query-string parameters of a table request. */
export interface ParsedQuery {
  select: SelectItem[] | null;
  where: Array<Condition | Logic>;
  order: OrderTerm[];
  limit: number | null;
  offset: number | null;
  onConflict: string[] | null;
  columns: string[] | null;
}

/** A plain SQL identifier (column, table, alias). */
export function isIdentifier(s: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(s);
}

/**
 * Splits `text` at `sep` outside double quotes and parentheses (the separators of select, order and column
 * lists; or= terms and in.() lists use the scanners below). Returns null when quotes or parentheses do not balance.
 */
export function splitTopLevel(text: string, sep = ','): string[] | null {
  const out: string[] = [];
  let depth = 0;
  let inQuote = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuote) {
      if (ch === '\\') i++;
      else if (ch === '"') inQuote = false;
      continue;
    }
    if (ch === '"') inQuote = true;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return null;
    } else if (ch === sep && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (inQuote || depth !== 0) return null;
  out.push(text.slice(start));
  return out;
}

/** `"a\"b"` → `a"b` (backslash escapes, as postgrest-js writes quoted values). */
export function unquote(text: string): string {
  let out = '';
  for (let i = 1; i < text.length - 1; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length - 1) {
      out += text[i + 1];
      i++;
    } else out += ch;
  }
  return out;
}

export function isQuoted(text: string): boolean {
  return text.length >= 2 && text.startsWith('"') && text.endsWith('"');
}

// ===== Value scanners of or=() terms and in.() lists (PostgREST's list grammar) =====
//
// A value is quoted only when it begins with `"` and its closing quote is followed by `,`, `)` or the end of the
// text; a `{…}` value in an or= term is read whole up to the first `}`; any other value runs to the next `,` or
// `)`, so `(` and a `"` after the first character are ordinary characters, and so are spaces and tabs.

/** The index of the first character at or after `pos` that is not a space or a tab (PostgREST's `lexeme`). */
export function skipBlanks(text: string, pos: number): number {
  let i = pos;
  while (text[i] === ' ' || text[i] === '\t') i++;
  return i;
}

/** `text` without the spaces and tabs at its end. */
export function trimTrailingBlanks(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) end--;
  return text.slice(0, end);
}

/** A value read from `text` and the index just after it. */
export interface Scanned {
  value: string;
  end: number;
}

/** A double-quoted value at `pos` (backslash escapes), or null when it does not count as quoted. */
export function scanQuoted(text: string, pos: number): Scanned | null {
  if (text[pos] !== '"') return null;
  let value = '';
  for (let i = pos + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      if (i + 1 >= text.length) return null;
      value += text[i + 1];
      i++;
    } else if (ch === '"') {
      const next = text[i + 1];
      return next === undefined || next === ',' || next === ')' ? { value, end: i + 1 } : null;
    } else value += ch;
  }
  return null;
}

/** A `{…}` value at `pos` up to the first `}` with no `{` inside, or null. */
export function scanBraced(text: string, pos: number): Scanned | null {
  if (text[pos] !== '{') return null;
  for (let i = pos + 1; i < text.length; i++) {
    if (text[i] === '}') return { value: text.slice(pos, i + 1), end: i + 1 };
    if (text[i] === '{') return null;
  }
  return null;
}

/** Every character from `pos` up to the next `,` or `)` (or the end). */
export function scanPlain(text: string, pos: number): Scanned {
  let i = pos;
  while (i < text.length && text[i] !== ',' && text[i] !== ')') i++;
  return { value: text.slice(pos, i), end: i };
}
