// Links hidden from the translation model (SEO work order 2026-12-15, Phase 2.2).
//
//   hideLinks(html)                  every <a …> and every <span data-link …> becomes <lN>…</lN> (N from 1, document
//                                    order); the map keeps each original opening tag and element name, and whether the
//                                    link sat inside a heading
//   checkLinkTokens(translated, h)   the errors of a translated body: unknown, missing, duplicated, unclosed, empty,
//                                    nested tokens, and a token moved into a heading
//   restoreLinks(translated, h)      the original opening tags back; tokens named in `drop` lose their tags (the text
//                                    stays: a link the model broke becomes plain text, never a guessed link)
//
// Rules
//   - The model never sees an attribute of a link: no href, no data-link. Addresses are computed afterwards by
//     compileLinks() for the target language (links.ts).
//   - Only the tags of links are replaced; other inline tags (strong, em, code) stay as they are.
//   - Tag names are matched case-insensitively; <l12> is not <l1>.

import { tokenize, attr, type HtmlToken } from './html-tokens';

export interface HiddenLinks {
  html: string;
  /** token number -> original opening tag and element name */
  links: Map<number, { open: string; name: 'a' | 'span'; inHeading: boolean }>;
}

const HEADING = /^h[1-6]$/;
const TOKEN = /^l(\d+)$/;

function isLinkStart(t: HtmlToken): t is Extract<HtmlToken, { type: 'tag' }> {
  if (t.type !== 'tag' || t.closing) return false;
  if (t.name === 'a') return true;
  return t.name === 'span' && attr(t.raw, 'data-link') !== null;
}

/** Replaces link elements by numbered tokens. Unbalanced closing tags of links are left as they are. */
export function hideLinks(html: string): HiddenLinks {
  const tokens = tokenize(html);
  const links: HiddenLinks['links'] = new Map();
  const out: string[] = [];
  // open link elements: element name, token number (0 for a plain span that is not a link)
  const stack: Array<{ name: string; n: number }> = [];
  let headingDepth = 0;
  let next = 1;
  for (const t of tokens) {
    if (t.type !== 'tag') {
      out.push(t.type === 'text' ? t.value : t.raw);
      continue;
    }
    if (HEADING.test(t.name)) headingDepth += t.closing ? -1 : t.selfClosing ? 0 : 1;
    if (isLinkStart(t) && !t.selfClosing) {
      const n = next++;
      links.set(n, { open: t.raw, name: t.name as 'a' | 'span', inHeading: headingDepth > 0 });
      stack.push({ name: t.name, n });
      out.push(`<l${n}>`);
      continue;
    }
    if (t.name === 'span' && !t.closing && !t.selfClosing) {
      stack.push({ name: 'span', n: 0 });
      out.push(t.raw);
      continue;
    }
    if (t.closing && (t.name === 'a' || t.name === 'span')) {
      // close the innermost open element of that name
      let k = stack.length - 1;
      while (k >= 0 && stack[k].name !== t.name) k--;
      if (k >= 0) {
        const { n } = stack[k];
        stack.splice(k, 1);
        out.push(n > 0 ? `</l${n}>` : t.raw);
        continue;
      }
    }
    out.push(t.raw);
  }
  return { html: out.join(''), links };
}

export interface TokenError {
  n: number | null;
  problem: 'unknown' | 'missing' | 'duplicated' | 'unclosed' | 'empty' | 'nested' | 'moved_into_heading';
}

interface Seen {
  opens: number;
  closes: number;
  empty: boolean;
  nested: boolean;
  inHeading: boolean;
}

function scan(html: string): Map<number, Seen> {
  const seen = new Map<number, Seen>();
  const get = (n: number) => {
    let s = seen.get(n);
    if (!s) seen.set(n, (s = { opens: 0, closes: 0, empty: false, nested: false, inHeading: false }));
    return s;
  };
  const open: Array<{ n: number; text: string }> = [];
  let headingDepth = 0;
  for (const t of tokenize(html)) {
    if (t.type === 'text') {
      for (const o of open) o.text += t.value;
      continue;
    }
    if (t.type !== 'tag') continue;
    if (HEADING.test(t.name)) headingDepth += t.closing ? -1 : t.selfClosing ? 0 : 1;
    const m = TOKEN.exec(t.name);
    if (!m) continue;
    const n = Number(m[1]);
    const s = get(n);
    if (!t.closing) {
      s.opens++;
      if (open.length > 0) s.nested = true;
      if (headingDepth > 0) s.inHeading = true;
      open.push({ n, text: '' });
    } else {
      s.closes++;
      const k = open.map((o) => o.n).lastIndexOf(n);
      if (k >= 0) {
        if (open[k].text.trim() === '') s.empty = true;
        open.splice(k, 1);
      }
    }
  }
  return seen;
}

/** Errors of a translated body against the hidden source; empty when every token is intact. */
export function checkLinkTokens(translated: string, hidden: HiddenLinks): TokenError[] {
  const errors: TokenError[] = [];
  const seen = scan(translated);
  for (const [n, s] of seen) {
    if (!hidden.links.has(n)) {
      errors.push({ n, problem: 'unknown' });
      continue;
    }
    if (s.opens > 1 || s.closes > 1) errors.push({ n, problem: 'duplicated' });
    else if (s.opens !== s.closes) errors.push({ n, problem: 'unclosed' });
    else if (s.empty) errors.push({ n, problem: 'empty' });
    else if (s.nested) errors.push({ n, problem: 'nested' });
    else if (s.inHeading && !hidden.links.get(n)!.inHeading) errors.push({ n, problem: 'moved_into_heading' });
  }
  for (const n of hidden.links.keys()) if (!seen.has(n)) errors.push({ n, problem: 'missing' });
  return errors.sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
}

/** One line per error for the retry prompt (token names only, no article text). */
export function describeTokenErrors(errors: readonly TokenError[]): string {
  return errors.map((e) => `<l${e.n}>: ${e.problem.replace(/_/g, ' ')}`).join('\n');
}

/**
 * Puts the original opening tags back. Tokens in `drop` (and any token unknown to the source) lose their tags and keep
 * their text, so the result never holds an <lN> tag.
 */
export function restoreLinks(translated: string, hidden: HiddenLinks, drop: ReadonlySet<number> = new Set()): string {
  const out: string[] = [];
  for (const t of tokenize(translated)) {
    if (t.type !== 'tag') {
      out.push(t.type === 'text' ? t.value : t.raw);
      continue;
    }
    const m = TOKEN.exec(t.name);
    if (!m) {
      out.push(t.raw);
      continue;
    }
    const n = Number(m[1]);
    const link = hidden.links.get(n);
    if (!link || drop.has(n)) continue;
    out.push(t.closing ? `</${link.name}>` : link.open);
  }
  return out.join('');
}

/** The token numbers named by errors (what restoreLinks drops after the second failed answer). */
export function tokensToDrop(errors: readonly TokenError[]): Set<number> {
  return new Set(errors.map((e) => e.n).filter((n): n is number => n !== null));
}
