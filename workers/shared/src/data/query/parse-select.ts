// Parser of the select grammar (PHASE7_SPEC.md §4.4.2):
//
//   select := item ("," item)*
//   item   := "*" | column | embed
//   column := name | '"' quoted '"'
//   embed  := [alias ":"] relation "(" select ")"        (depth ≤ 3)
//
// Refused with 400 PGRST100: column aliases, casts, JSON paths, aggregates, !inner/!left/FK hints, spread.

import { MAX_EMBED_DEPTH } from '../constants';
import { parseError } from '../errors';
import type { SelectItem } from '../types';
import { isIdentifier, isQuoted, splitTopLevel, unquote } from './ast';

/** Removes whitespace outside double quotes (as postgrest-js does before sending). */
function stripWhitespace(text: string): string {
  let out = '';
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuote) {
      out += ch;
      if (ch === '\\' && i + 1 < text.length) {
        out += text[i + 1];
        i++;
      } else if (ch === '"') inQuote = false;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      out += ch;
    } else if (!/\s/.test(ch)) out += ch;
  }
  return out;
}

function fail(original: string, details: string): never {
  throw parseError(`"failed to parse select parameter (${original})"`, details);
}

function parseItems(text: string, original: string, depth: number): SelectItem[] {
  if (depth > MAX_EMBED_DEPTH) fail(original, `embedded resources are limited to ${MAX_EMBED_DEPTH} levels`);
  const parts = splitTopLevel(text);
  if (parts === null) fail(original, 'unbalanced quotes or parentheses');
  const items: SelectItem[] = [];
  for (const part of parts) {
    if (part === '') fail(original, 'empty select item');
    items.push(parseItem(part, original, depth));
  }
  return items;
}

function parseItem(part: string, original: string, depth: number): SelectItem {
  if (part === '*') return { kind: 'star' };
  if (isQuoted(part)) return { kind: 'column', name: unquote(part) };
  if (part.startsWith('...')) fail(original, 'spread embeds are not supported');
  if (part.includes('::')) fail(original, 'casts are not supported');
  if (part.includes('->')) fail(original, 'JSON paths are not supported');
  const open = part.indexOf('(');
  if (open === -1) {
    if (part.includes(':')) fail(original, 'column aliases are not supported');
    if (part.includes('!')) fail(original, 'hints are not supported');
    if (!isIdentifier(part)) fail(original, `unexpected "${part}"`);
    return { kind: 'column', name: part };
  }
  if (!part.endsWith(')')) fail(original, `unexpected text after "${part.slice(0, open)}(…)"`);
  const head = part.slice(0, open);
  const inner = part.slice(open + 1, -1);
  if (head.includes('!')) fail(original, '!inner, !left and foreign-key hints are not supported');
  const colon = head.indexOf(':');
  const alias = colon === -1 ? null : head.slice(0, colon);
  const relation = colon === -1 ? head : head.slice(colon + 1);
  if (alias !== null && !isIdentifier(alias)) fail(original, `invalid alias "${alias}"`);
  if (!isIdentifier(relation)) fail(original, `invalid relation "${relation}"`);
  if (inner === '') fail(original, 'aggregates and empty embeds are not supported');
  return { kind: 'embed', relation, alias, items: parseItems(inner, original, depth + 1) };
}

/** Parses a `select=` value; an empty value is `*`. Throws DataError(400, PGRST100). */
export function parseSelect(text: string): SelectItem[] {
  const stripped = stripWhitespace(text);
  if (stripped === '') return [{ kind: 'star' }];
  // depth = number of enclosing embeds: the items of a third-level embed are at depth 3.
  return parseItems(stripped, text, 0);
}
