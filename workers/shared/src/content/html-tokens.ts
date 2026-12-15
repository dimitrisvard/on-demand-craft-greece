// A small, lossless HTML tokenizer for article bodies (SEO work order 2026-12-15, Phase 2.3).
//
//   tokenize(html)      text, tag and comment tokens; serialize(tokenize(html)) === html for every input
//   serialize(tokens)   the HTML of a token list
//   tagSequence(html)   the tags only (name + closing flag), used by the "structure unchanged" property tests
//
// Rules
//   - No regex runs over the whole document: one left-to-right scan, quotes inside tags respected.
//   - A '<' that does not start a tag, a closing tag, a comment or a declaration stays text.
//   - Nothing is decoded or normalised here; callers change text tokens and keep tag tokens as they are.

export type HtmlToken =
  | { type: 'text'; value: string }
  | { type: 'comment'; raw: string }
  | { type: 'tag'; raw: string; name: string; closing: boolean; selfClosing: boolean };

/** Tokens of an HTML string. Lossless: serialize() gives back the same string. */
export function tokenize(html: string): HtmlToken[] {
  const out: HtmlToken[] = [];
  let i = 0;
  let textStart = 0;
  const n = html.length;
  const flushText = (end: number) => {
    if (end > textStart) out.push({ type: 'text', value: html.slice(textStart, end) });
  };
  while (i < n) {
    if (html.charCodeAt(i) !== 60 /* < */) {
      i++;
      continue;
    }
    // comment
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      const stop = end === -1 ? n : end + 3;
      flushText(i);
      out.push({ type: 'comment', raw: html.slice(i, stop) });
      i = stop;
      textStart = i;
      continue;
    }
    const next = html[i + 1] ?? '';
    const isTagStart = /[A-Za-z]/.test(next) || (next === '/' && /[A-Za-z]/.test(html[i + 2] ?? '')) || next === '!' || next === '?';
    if (!isTagStart) {
      i++;
      continue;
    }
    // scan to the closing '>' outside quotes
    let j = i + 1;
    let quote: string | null = null;
    while (j < n) {
      const c = html[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") {
        // a quote only opens inside an attribute value (after '=' and optional spaces)
        let k = j - 1;
        while (k > i && (html[k] === ' ' || html[k] === '\t' || html[k] === '\n')) k--;
        if (html[k] === '=') quote = c;
      } else if (c === '>') {
        break;
      } else if (c === '<') {
        // a stray '<' before any '>' means the first '<' was not a tag
        break;
      }
      j++;
    }
    if (j >= n || html[j] !== '>') {
      // unterminated tag: keep as text
      i++;
      continue;
    }
    const raw = html.slice(i, j + 1);
    flushText(i);
    const closing = raw[1] === '/';
    const nameMatch = /^<\/?([A-Za-z][A-Za-z0-9:-]*)/.exec(raw);
    const name = nameMatch ? nameMatch[1].toLowerCase() : raw[1] === '!' ? '!' : '?';
    out.push({ type: 'tag', raw, name, closing, selfClosing: /\/\s*>$/.test(raw) || VOID.has(name) });
    i = j + 1;
    textStart = i;
  }
  flushText(n);
  return out;
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** The HTML of a token list. */
export function serialize(tokens: readonly HtmlToken[]): string {
  let s = '';
  for (const t of tokens) s += t.type === 'text' ? t.value : t.raw;
  return s;
}

/** The tags of a document in order, as "name" or "/name" (structure check of the property tests). */
export function tagSequence(html: string): string[] {
  const out: string[] = [];
  for (const t of tokenize(html)) if (t.type === 'tag') out.push(t.closing ? `/${t.name}` : t.name);
  return out;
}

/** Value of one attribute of a tag token (unquoted, single or double quotes), or null. Entities are not decoded. */
export function attr(raw: string, name: string): string | null {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = re.exec(raw);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? '';
}
