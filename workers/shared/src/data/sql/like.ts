// like and ilike pattern parsing and their SQL forms (PHASE7_SPEC.md §4.4.3, F7-10).
//
// `*` becomes `%` first (PostgREST's alias). The pattern is then read left to right: `\x` is the literal `x` (so
// `\%`, `\_`, `\\` are literals, Postgres's default escape), an unescaped `%` is "any run", an unescaped `_` is "one
// character", everything else is literal. The bound values are the unescaped literal runs, never the raw pattern.
//
// D1 refuses LIKE/GLOB patterns over 50 bytes, so the SQL form is chosen to avoid long patterns:
//   like   no wildcard → c = ?                        (any length)
//          %run%       → instr(c, ?) > 0                (any length)
//          GLOB form ≤ 50 bytes → c GLOB ?              (case-sensitive, as Postgres like)
//          run%  / %run → substr(c, 1, n) = ? / substr(c, -n) = ?   (any length)
//          only _ wildcards → length(c) = n AND substr(c, pos, len) = ? AND …
//          otherwise 400 PGRST100 "pattern too long"
//   ilike  the same with both sides folded by lower() (ASCII only, F7-10); the LIKE form `lower(c) LIKE lower(?)
//          ESCAPE '\'` stands in for GLOB.

import { D1_MAX_PATTERN_BYTES } from '../constants';
import { parseError, pgError } from '../errors';
import { cat, frag } from './json-expr';
import type { Frag } from './json-expr';

export type LikeToken = { kind: 'lit'; text: string } | { kind: 'any' } | { kind: 'one' };

/** Tokens of a like/ilike pattern; consecutive literals merged, consecutive `%` collapsed. */
export function likeTokens(pattern: string): LikeToken[] {
  const p = pattern.replace(/\*/g, '%');
  const out: LikeToken[] = [];
  const pushLit = (ch: string) => {
    const last = out[out.length - 1];
    if (last?.kind === 'lit') last.text += ch;
    else out.push({ kind: 'lit', text: ch });
  };
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === '\\') {
      if (i + 1 >= p.length) throw pgError(400, '22025', 'LIKE pattern must not end with escape character');
      pushLit(p[i + 1]);
      i++;
    } else if (ch === '%') {
      if (out[out.length - 1]?.kind !== 'any') out.push({ kind: 'any' });
    } else if (ch === '_') out.push({ kind: 'one' });
    else pushLit(ch);
  }
  return out;
}

const bytes = (s: string) => new TextEncoder().encode(s).length;
const chars = (s: string) => [...s].length;

function globForm(tokens: readonly LikeToken[]): string {
  return tokens
    .map((t) => (t.kind === 'any' ? '*' : t.kind === 'one' ? '?' : t.text.replace(/[*?[]/g, (m) => `[${m}]`)))
    .join('');
}

function likeForm(tokens: readonly LikeToken[]): string {
  return tokens.map((t) => (t.kind === 'any' ? '%' : t.kind === 'one' ? '_' : t.text.replace(/[\\%_]/g, (m) => `\\${m}`))).join('');
}

/** `length(c) = n AND substr(c, pos, len) = ? AND …` for a pattern whose only wildcards are `_`. */
function underscoreForm(expr: string, tokens: readonly LikeToken[], fold: boolean): Frag {
  const f = (x: string) => (fold ? `lower(${x})` : x);
  const terms: Frag[] = [];
  let pos = 1;
  for (const t of tokens) {
    if (t.kind === 'one') pos += 1;
    else if (t.kind === 'lit') {
      const n = chars(t.text);
      terms.push(frag(`${f(`substr(${expr}, ${pos}, ${n})`)} = ${f('?')}`, [t.text]));
      pos += n;
    }
  }
  return cat(`length(${expr}) = ${pos - 1}`, ...terms.map((t) => cat(' AND ', t)));
}

function tooLong(): never {
  throw parseError('pattern too long', `like/ilike patterns that need more than ${D1_MAX_PATTERN_BYTES} bytes are only supported as a literal, %term%, prefix%, %suffix or with _ wildcards`);
}

/** SQL for `expr like|ilike pattern` (without negation). */
export function likeSql(expr: string, pattern: string, fold: boolean): Frag {
  const tokens = likeTokens(pattern);
  const f = (x: string) => (fold ? `lower(${x})` : x);
  const wild = tokens.filter((t) => t.kind !== 'lit');
  const lits = tokens.filter((t): t is { kind: 'lit'; text: string } => t.kind === 'lit');

  if (wild.length === 0) return frag(`${f(expr)} = ${f('?')}`, [lits[0]?.text ?? '']);
  if (tokens.length === 3 && tokens[0].kind === 'any' && tokens[1].kind === 'lit' && tokens[2].kind === 'any') {
    return frag(`instr(${f(expr)}, ${f('?')}) > 0`, [tokens[1].text]);
  }
  if (tokens.length === 1 && tokens[0].kind === 'any') return frag(`${expr} IS NOT NULL`);

  if (fold) {
    const p = likeForm(tokens);
    if (bytes(p) <= D1_MAX_PATTERN_BYTES) return frag(`lower(${expr}) LIKE lower(?) ESCAPE '\\'`, [p]);
  } else {
    const g = globForm(tokens);
    if (bytes(g) <= D1_MAX_PATTERN_BYTES) return frag(`${expr} GLOB ?`, [g]);
  }

  if (tokens.length === 2 && tokens[0].kind === 'lit' && tokens[1].kind === 'any') {
    const n = chars(tokens[0].text);
    return frag(`${f(`substr(${expr}, 1, ${n})`)} = ${f('?')}`, [tokens[0].text]);
  }
  if (tokens.length === 2 && tokens[0].kind === 'any' && tokens[1].kind === 'lit') {
    const n = chars(tokens[1].text);
    return frag(`length(${expr}) >= ${n} AND ${f(`substr(${expr}, -${n})`)} = ${f('?')}`, [tokens[1].text]);
  }
  if (!tokens.some((t) => t.kind === 'any')) return underscoreForm(expr, tokens, fold);
  return tooLong();
}

/** Every literal run of a pattern (for tests and diagnostics). */
export function likeLiterals(pattern: string): string[] {
  return likeTokens(pattern).flatMap((t) => (t.kind === 'lit' ? [t.text] : []));
}
