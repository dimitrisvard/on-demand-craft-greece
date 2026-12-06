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
 * Splits `text` at `sep` outside double quotes and parentheses (the separators of select lists, or= terms and
 * in.() lists). Returns null when quotes or parentheses do not balance.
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
