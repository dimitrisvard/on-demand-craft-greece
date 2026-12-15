// Markup cleaning of one article body (SEO work order 2026-12-15, Phase 4.4). Runs inside linkPass(), so the
// generator, the translator, the editor save and the nightly pass all store clean bodies.
//
//   cleanArticleMarkup(html)
//     - <br> used as a spacer between block elements is removed (a <br> whose neighbours, past whitespace and other
//       <br>, are a block tag or the start/end of the body); a <br> inside running text stays
//     - empty paragraphs (only whitespace, &nbsp; or <br>) are removed
//     - inline style attributes are removed (spacing and table layout belong to blog-content.css)
//     - an <h1> in the body becomes <h2> (the template prints the page's one H1)
//     - heading order: the first heading is H2 and no heading is more than one level below the previous one
//     - <th> inside <thead> gets scope="col"
//     - Markdown **bold** left in text becomes <strong>
//   Tables keep every tag (only style and scope attributes change); text is never reworded. Idempotent.

import { serialize, tokenize, type HtmlToken } from './html-tokens';

const BLOCK = new Set([
  'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'blockquote', 'section', 'article', 'figure', 'figcaption', 'pre', 'hr', 'dl', 'dt', 'dd', 'caption',
]);
const TABLE_CELL = new Set(['td', 'th', 'caption']);

const isBlank = (t: HtmlToken) => t.type === 'text' && /^(\s|&nbsp;|&#160;| )*$/.test(t.value);
const isBr = (t: HtmlToken) => t.type === 'tag' && t.name === 'br';
const isBlockTag = (t: HtmlToken) => t.type === 'tag' && BLOCK.has(t.name);

function stripStyle(raw: string): string {
  return raw.replace(/\s+style\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function retag(raw: string, level: number): string {
  return raw.replace(/^<(\/?)h[1-6]\b/i, `<$1h${level}`);
}

/** Spacer <br>: past blanks and other <br>, both neighbours or one neighbour is a block tag / the edge of the body. */
function spacerBrs(tokens: HtmlToken[]): Set<number> {
  const drop = new Set<number>();
  let depthCell = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'tag' && TABLE_CELL.has(t.name)) depthCell += t.closing ? -1 : 1;
    if (!isBr(t) || depthCell > 0) continue;
    let a = i - 1;
    while (a >= 0 && (isBlank(tokens[a]) || isBr(tokens[a]))) a--;
    let b = i + 1;
    while (b < tokens.length && (isBlank(tokens[b]) || isBr(tokens[b]))) b++;
    const before = a < 0 || isBlockTag(tokens[a]);
    const after = b >= tokens.length || isBlockTag(tokens[b]);
    if (before || after) drop.add(i);
  }
  return drop;
}

function markdownBold(text: string): string {
  return text.replace(/\*\*([^*\n<>]{1,200}?)\*\*/g, '<strong>$1</strong>');
}

export function cleanArticleMarkup(html: string): string {
  if (!html) return html;
  let tokens = tokenize(html);

  // 1. spacer <br>
  const drop = spacerBrs(tokens);
  if (drop.size) tokens = tokens.filter((_, i) => !drop.has(i));

  // 2. empty paragraphs (repeat once: removing one can expose none other, paragraphs do not nest)
  const out: HtmlToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'tag' && t.name === 'p' && !t.closing) {
      let j = i + 1;
      while (j < tokens.length && (isBlank(tokens[j]) || isBr(tokens[j]))) j++;
      const close = tokens[j];
      if (close && close.type === 'tag' && close.name === 'p' && close.closing) {
        i = j;
        continue;
      }
    }
    out.push(t);
  }
  tokens = out;

  // 3. attributes, headings, Markdown
  let last = 1;
  const headingStack: number[] = [];
  let inThead = false;
  let inCode = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'text') {
      if (!inCode && t.value.includes('**')) {
        const v = markdownBold(t.value);
        if (v !== t.value) tokens[i] = { type: 'text', value: v };
      }
      continue;
    }
    if (t.type !== 'tag') continue;
    let raw = t.raw;
    if (/\sstyle\s*=/i.test(raw)) raw = stripStyle(raw);
    if (t.name === 'pre' || t.name === 'code') inCode += t.closing ? -1 : 1;
    if (t.name === 'thead') inThead = !t.closing;
    if (t.name === 'th' && !t.closing && inThead && !/\sscope\s*=/i.test(raw)) raw = raw.replace(/^<th\b/i, '<th scope="col"');
    const hm = /^h([1-6])$/.exec(t.name);
    if (hm) {
      if (!t.closing) {
        const want = Math.max(2, Math.min(Number(hm[1]), last + 1));
        headingStack.push(want);
        last = want;
        raw = retag(raw, want);
      } else {
        raw = retag(raw, headingStack.pop() ?? Math.max(2, Number(hm[1])));
      }
    }
    if (raw !== t.raw) tokens[i] = { ...t, raw, name: hm ? /^<\/?h([1-6])/i.exec(raw)![0].replace(/[</]/g, '').toLowerCase() : t.name };
  }
  const result = serialize(tokens);
  return result;
}
