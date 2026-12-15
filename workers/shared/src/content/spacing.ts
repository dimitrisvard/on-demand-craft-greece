// Spacing around inline elements in article HTML (SEO work order 2026-12-15, Phase 2.3).
//
//   normalizeInlineSpacing(html, lang?)   one space where a word touches a link or another inline element, the
//                                          whitespace inside an inline element moved outside it, space runs collapsed
//   trimBlockEdges(html)                  trims only the start of the first and the end of the last text of a block
//                                          element (p, li, td, th, h1-h6, blockquote); text next to an inline element
//                                          is never trimmed (replaces the text-node trim of cleanHtmlContent, cause R1)
//
// Rules
//   - Token based (html-tokens.ts): only the whitespace at the edge of a text token that touches an inline element
//     changes. Tags are never added, removed or edited, so the tag sequence and every table keep their structure.
//   - Inline elements: a, strong, b, em, i, span, code, mark (not sub, sup, br).
//   - Before an opening inline tag one space is added when the text before ends in a letter, a digit or one of
//     , ; : . ! ? ) ] % ° » ” ’ (not after ( [ / - – « „ “ ‘, a straight quote, or at the start of a block).
//   - After a closing inline tag one space is added when the text after starts with a letter, a digit, an opening
//     bracket or an opening quote (never before . , ; : ! ? ) ] % / - – » ” ’ …).
//   - In de, cs, hu, pl, da (quotes „…“ or »…«) “ and « close a quotation, so no space is added before them and
//     none after an opening » in da.
//   - pre and code contents are left untouched. Non-breaking spaces count as whitespace and are never collapsed.
//   - Idempotent: normalizeInlineSpacing(normalizeInlineSpacing(x)) === normalizeInlineSpacing(x).

import { serialize, tokenize, type HtmlToken } from './html-tokens';

export const INLINE_TAGS: ReadonlySet<string> = new Set(['a', 'strong', 'b', 'em', 'i', 'span', 'code', 'mark']);
export const BLOCK_TAGS: ReadonlySet<string> = new Set(['p', 'li', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'figcaption', 'dt', 'dd', 'caption']);

const WS = /[\s ]/;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const ADD_AFTER_BEFORE_OPEN = new Set([',', ';', ':', '.', '!', '?', ')', ']', '%', '°', '»', '”', '’']);
const OPENING_BRACKETS = new Set(['(', '[']);

/** Languages whose closing quote is “ (low-high quotes „…“). */
const LOW_HIGH_QUOTES = new Set(['de', 'cs', 'hu', 'pl', 'sk', 'da']);

const ENTITY_CHARS: Record<string, string> = {
  nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  laquo: '«', raquo: '»', bdquo: '„', ndash: '–', mdash: '—', hellip: '…', deg: '°', percnt: '%', thinsp: ' ',
};

function decodeEntity(e: string): string | null {
  const m = /^&(#x[0-9a-f]+|#\d+|[a-z]+);$/i.exec(e);
  if (!m) return null;
  const body = m[1];
  if (body[0] === '#') {
    const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : null;
  }
  return ENTITY_CHARS[body.toLowerCase()] ?? null;
}

/** The last visible character of a text (a trailing entity is decoded). */
function lastChar(text: string): string {
  const m = /&(#x[0-9a-f]+|#\d+|[a-z]+);$/i.exec(text);
  if (m) return decodeEntity(m[0]) ?? ';';
  return text.slice(-1);
}

/** The first visible character of a text (a leading entity is decoded). */
function firstChar(text: string): string {
  const m = /^&(#x[0-9a-f]+|#\d+|[a-z]+);/i.exec(text);
  if (m) return decodeEntity(m[0]) ?? '&';
  return Array.from(text)[0] ?? '';
}

function isInlineTag(t: HtmlToken | undefined): t is Extract<HtmlToken, { type: 'tag' }> {
  return !!t && t.type === 'tag' && INLINE_TAGS.has(t.name) && !t.selfClosing;
}

function isOpenInline(t: HtmlToken | undefined): boolean {
  return isInlineTag(t) && !t.closing;
}

function isCloseInline(t: HtmlToken | undefined): boolean {
  return isInlineTag(t) && t.closing;
}

/** Marks tokens inside pre or code (the code tags themselves are not marked). */
function protectedMask(tokens: readonly HtmlToken[]): boolean[] {
  const mask: boolean[] = new Array(tokens.length).fill(false);
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'tag' && (t.name === 'pre' || t.name === 'code') && !t.selfClosing) {
      if (t.closing) depth = Math.max(0, depth - 1);
      else depth++;
      continue;
    }
    mask[i] = depth > 0;
  }
  return mask;
}

function needsSpaceBeforeOpen(prevText: string): boolean {
  if (!prevText) return false;
  const c = lastChar(prevText);
  if (!c || WS.test(c)) return false;
  return LETTER_OR_DIGIT.test(c) || ADD_AFTER_BEFORE_OPEN.has(c);
}

function needsSpaceAfterClose(nextText: string, lang: string): boolean {
  if (!nextText) return false;
  const c = firstChar(nextText);
  if (!c || WS.test(c)) return false;
  if (LETTER_OR_DIGIT.test(c) || OPENING_BRACKETS.has(c)) return true;
  if (c === '„') return true;
  if (c === '«') return lang !== 'da';
  if (c === '“' || c === '‘') return !LOW_HIGH_QUOTES.has(lang);
  return false;
}

/** The nearest text token from index i in direction dir, crossing inline tags only ('' when none). */
function nearestText(tokens: readonly HtmlToken[], i: number, dir: 1 | -1): string {
  for (let k = i + dir; k >= 0 && k < tokens.length; k += dir) {
    const t = tokens[k];
    if (t.type === 'text') return t.value;
    if (!isInlineTag(t)) return '';
  }
  return '';
}

/** Moves whitespace from the inside edges of inline elements to the outside (fixpoint over nested elements). */
function moveWhitespaceOutside(tokens: HtmlToken[], lang: string): HtmlToken[] {
  void lang;
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 20) {
    changed = false;
    const mask = protectedMask(tokens);
    for (let i = 0; i < tokens.length; i++) {
      if (mask[i]) continue;
      const t = tokens[i];
      // leading whitespace right after an opening inline tag
      if (isOpenInline(t) && tokens[i + 1]?.type === 'text' && !mask[i + 1]) {
        const next = tokens[i + 1] as { type: 'text'; value: string };
        const m = /^[ \t\n\r]+/.exec(next.value);
        if (m) {
          next.value = next.value.slice(m[0].length);
          placeSpaceBefore(tokens, i);
          changed = true;
        }
      }
      // trailing whitespace right before a closing inline tag
      if (isCloseInline(t) && tokens[i - 1]?.type === 'text' && !mask[i - 1]) {
        const prev = tokens[i - 1] as { type: 'text'; value: string };
        const m = /[ \t\n\r]+$/.exec(prev.value);
        if (m) {
          prev.value = prev.value.slice(0, prev.value.length - m[0].length);
          placeSpaceAfter(tokens, i);
          changed = true;
        }
      }
    }
    if (changed) tokens = tokens.filter((t) => t.type !== 'text' || t.value.length > 0);
  }
  return tokens;
}

function placeSpaceBefore(tokens: HtmlToken[], i: number): void {
  const prev = tokens[i - 1];
  if (prev?.type === 'text') {
    if (!WS.test(prev.value.slice(-1)) && prev.value.length > 0) prev.value += ' ';
    else if (prev.value.length === 0) prev.value = ' ';
    return;
  }
  if (isOpenInline(prev) || isCloseInline(prev)) tokens.splice(i, 0, { type: 'text', value: ' ' });
  // after a block tag, a comment or at the start: the space is dropped (meaningless at a block edge)
}

function placeSpaceAfter(tokens: HtmlToken[], i: number): void {
  const next = tokens[i + 1];
  if (next?.type === 'text') {
    if (next.value.length > 0 && !WS.test(next.value[0])) next.value = ' ' + next.value;
    else if (next.value.length === 0) next.value = ' ';
    return;
  }
  if (isOpenInline(next) || isCloseInline(next)) tokens.splice(i + 1, 0, { type: 'text', value: ' ' });
}

/** One space where a word touches an inline element; see the rules at the top of the file. */
export function normalizeInlineSpacing(html: string, lang = 'en'): string {
  if (!html) return html;
  let tokens = tokenize(html);
  tokens = moveWhitespaceOutside(tokens, lang);
  const mask = protectedMask(tokens);
  for (let i = 0; i < tokens.length; i++) {
    if (mask[i]) continue;
    const t = tokens[i];
    if (isOpenInline(t)) {
      const prev = tokens[i - 1];
      if (prev?.type === 'text' && !mask[i - 1] && needsSpaceBeforeOpen(prev.value)) prev.value += ' ';
    } else if (isCloseInline(t)) {
      const next = tokens[i + 1];
      if (next?.type === 'text' && !mask[i + 1] && needsSpaceAfterClose(next.value, lang)) next.value = ' ' + next.value;
    }
  }
  // a closing inline tag directly followed by an opening one ("<strong>Label:</strong><a>text</a>"): one space
  // when the visible text on both sides would otherwise run together
  for (let i = 0; i < tokens.length - 1; i++) {
    if (mask[i] || !isCloseInline(tokens[i]) || !isOpenInline(tokens[i + 1])) continue;
    const before = nearestText(tokens, i, -1);
    const after = nearestText(tokens, i + 1, 1);
    if (before && after && needsSpaceBeforeOpen(before) && needsSpaceAfterClose(after, lang)) {
      tokens.splice(i + 1, 0, { type: 'text', value: ' ' });
      mask.splice(i + 1, 0, false);
      i++;
    }
  }
  // collapse runs of plain spaces (not newlines, not no-break spaces), outside pre and code
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'text' && !mask[i]) t.value = t.value.replace(/ {2,}/g, ' ');
  }
  // a space that ends one text token and starts the next across an inline tag: keep the outer one only
  for (let i = 1; i < tokens.length - 1; i++) {
    const t = tokens[i];
    if (!isInlineTag(t) || mask[i]) continue;
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    if (prev?.type === 'text' && next?.type === 'text' && !mask[i - 1] && !mask[i + 1] && / $/.test(prev.value) && /^ /.test(next.value)) {
      if (isOpenInline(t)) next.value = next.value.slice(1);
      else prev.value = prev.value.slice(0, -1);
    }
  }
  return serialize(tokens.filter((t) => t.type !== 'text' || t.value.length > 0));
}

/** Trims the first text of each block element at its start and the last text at its end; nothing else. */
export function trimBlockEdges(html: string): string {
  if (!html) return html;
  const tokens = tokenize(html);
  const mask = protectedMask(tokens);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'tag' || !BLOCK_TAGS.has(t.name) || mask[i]) continue;
    if (!t.closing) {
      const next = tokens[i + 1];
      if (next?.type === 'text' && !mask[i + 1]) next.value = next.value.replace(/^[ \t\n\r]+/, '');
    } else {
      const prev = tokens[i - 1];
      if (prev?.type === 'text' && !mask[i - 1]) prev.value = prev.value.replace(/[ \t\n\r]+$/, '');
    }
  }
  return serialize(tokens.filter((t) => t.type !== 'text' || t.value.length > 0));
}
