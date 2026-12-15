// The link pass of one article body (SEO work order 2026-12-15, Phases 2.1 and 2.3): the one function the nightly
// pass, the dashboard "Fix Links" button, the generator and the translator run after they write HTML.
//
//   linkPass(html, lang, ctx, index)
//     1. every internal <a href> without data-link is turned into a reference (hrefToRef); an internal address that
//        cannot be mapped is reported and left as it is (never guessed), only its target attribute is dropped
//     2. compileLinks: href computed for the language from the reference, a target with no version in the language
//        becomes <span data-link> (text kept), sources get rel="noopener" (+ hreflang)
//     3. normalizeInlineSpacing: whitespace around inline elements (tables and tag order never change)
//   Before step 1 cleanArticleMarkup (markup.ts, Phase 4.4) removes spacer <br>, empty paragraphs, inline styles and
//   a body <h1>, fixes heading order and adds scope="col"; tables keep every tag.
//   Idempotent: linkPass(linkPass(x).html).html === linkPass(x).html.

import { attr, serialize, tokenize, type HtmlToken } from './html-tokens';
import { compileLinksDetailed, formatRef, hrefToRef, type ArticleIndex, type LinkContext } from './links';
import { cleanArticleMarkup } from './markup';
import { normalizeInlineSpacing } from './spacing';

export interface LinkPassResult {
  html: string;
  /** True when html differs from the input. */
  changed: boolean;
  /** Legacy anchors turned into references. */
  converted: number;
  /** Internal addresses that could not be mapped to a reference (left as they are). */
  unmapped: string[];
  /** References without a target in this language (rendered as span). */
  unresolved: string[];
  /** data-link values that are not references. */
  invalid: string[];
  /** External addresses written by hand (no data-link): the validator refuses them on save. */
  external: string[];
}

const SITE = /^https?:\/\/(?:www\.)?micronshub\.eu(?=\/|$)/i;

/** True for an address on this site (relative or absolute). */
export function isInternalHref(href: string): boolean {
  const h = href.trim();
  if (SITE.test(h)) return true;
  return h.startsWith('/') && !h.startsWith('//');
}

function escapeAttr(v: string): string {
  return v.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z]+);)/gi, '&amp;').replace(/"/g, '&quot;');
}

/** The opening tag without the named attributes (original text of the others kept). */
function withoutAttributes(raw: string, drop: readonly string[]): string {
  const name = /^<([A-Za-z][A-Za-z0-9:-]*)/.exec(raw)?.[1] ?? 'a';
  const inner = raw.replace(/^<[A-Za-z][A-Za-z0-9:-]*/, '').replace(/\/?>$/, '');
  const out: string[] = [];
  const re = /([^\s=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner)) !== null) {
    if (drop.includes(m[1].toLowerCase())) continue;
    out.push(m[0]);
  }
  return `<${name}${out.length ? ' ' + out.join(' ') : ''}>`;
}

/** Step 1: legacy anchors to references. */
function convertLegacyAnchors(html: string, index: ArticleIndex): { html: string; converted: number; unmapped: string[]; external: string[] } {
  const tokens = tokenize(html);
  let converted = 0;
  const unmapped: string[] = [];
  const external: string[] = [];
  let touched = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'tag' || t.closing || t.name !== 'a') continue;
    if (attr(t.raw, 'data-link') !== null) continue;
    const href = attr(t.raw, 'href');
    if (href === null) continue;
    if (/^(mailto:|tel:|#)/i.test(href.trim())) continue;
    if (!isInternalHref(href)) {
      external.push(href);
      continue;
    }
    const ref = hrefToRef(href, index);
    if (!ref) {
      unmapped.push(href);
      const raw = withoutAttributes(t.raw, ['target']);
      if (raw !== t.raw) {
        tokens[i] = { ...t, raw } as HtmlToken;
        touched = true;
      }
      continue;
    }
    const rest = withoutAttributes(t.raw, ['href', 'target', 'rel', 'hreflang']).replace(/^<a/, '').replace(/>$/, '');
    tokens[i] = { type: 'tag', raw: `<a data-link="${escapeAttr(formatRef(ref))}"${rest}>`, name: 'a', closing: false, selfClosing: false };
    converted++;
    touched = true;
  }
  return { html: touched ? serialize(tokens) : html, converted, unmapped, external };
}

/** The link pass of one body in one language; see the top of the file. */
export function linkPass(html: string, lang: string, ctx: LinkContext, index: ArticleIndex): LinkPassResult {
  const step1 = convertLegacyAnchors(cleanArticleMarkup(html), index);
  const compiled = compileLinksDetailed(step1.html, lang, ctx);
  const spaced = normalizeInlineSpacing(compiled.html, lang);
  return {
    html: spaced,
    changed: spaced !== html,
    converted: step1.converted,
    unmapped: step1.unmapped,
    unresolved: compiled.unresolved,
    invalid: compiled.invalid,
    external: step1.external,
  };
}

/**
 * The words of every <a> for which `drop(openTag, index)` is true, without the link (its tags removed, text kept).
 * `index` counts <a> elements in document order. Used to remove hand-written external links and source links that
 * break the validator rules; nothing else changes.
 */
export function unlinkAnchors(html: string, drop: (openTag: string, index: number) => boolean): string {
  const out: string[] = [];
  const stack: boolean[] = [];
  let index = 0;
  for (const t of tokenize(html)) {
    if (t.type !== 'tag' || t.name !== 'a') {
      out.push(t.type === 'text' ? t.value : t.raw);
      continue;
    }
    if (!t.closing) {
      const d = drop(t.raw, index++);
      if (!t.selfClosing) stack.push(d);
      if (!d) out.push(t.raw);
    } else {
      const d = stack.pop() ?? false;
      if (!d) out.push(t.raw);
    }
  }
  return out.join('');
}
