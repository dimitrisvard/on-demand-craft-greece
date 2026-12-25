// One proposed change of an article: a page title or an added paragraph (roadmap WP 7.2). Used twice: when the proposal
// is made (proposals.ts) and again when the owner has approved the text, which he may have edited (article-edit.ts).
//
// Rules
//   - Nothing else can be changed: not the address, not the H1, no styling, no existing sentence.
//   - Plain text only: no HTML and no Markdown. The text goes into the page escaped, as a <p> of the same kind as every
//     other one. The save would turn **x** into <strong>, and a second attempt would not find its own paragraph.
//   - Every sentence passes the claim filter of the public pages (middleware/labels): no lead times, prices,
//     certificates, guarantees or comparisons.
//   - A title follows the title rule of the articles (content/meta-rules.ts) and is never cut.

import { hasContentClaim } from '../../../../middleware/labels/contentPageLabels';
import { serialize, tokenize } from '../../../shared/src/content/html-tokens';
import { fitMetaTitle } from '../content/meta-rules';

export type ChangeKind = 'title' | 'section';

/** drafts.meta of channel article_edit. */
export interface ArticleChange extends Record<string, unknown> {
  kind: ChangeKind;
  article_id: string;
  /** title: the stored meta title that the proposal replaces. */
  before: string | null;
  /** section: text of the h2 the paragraph goes under. */
  heading: string | null;
}

export const SECTION_MIN = 80;
export const SECTION_MAX = 900;

export type ChangeProblem = 'unconfirmed_claim' | 'title_too_long' | 'text_length' | 'not_plain_text' | 'address_in_text';

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

export function changeProblem(kind: ChangeKind, text: string): ChangeProblem | null {
  if (/[<>]|[*_#`[\]{}|]{2,}|\[[^\]]*\]\(/.test(text)) return 'not_plain_text';
  if (/@|https?:|www\.|(?<![\p{L}\d])[a-z0-9-]+\.(?:com|eu|net|org|de|gr|io)(?![\p{L}])/iu.test(text)) return 'address_in_text';
  if (hasContentClaim(text)) return 'unconfirmed_claim';
  if (kind === 'title') return fitMetaTitle(text) ? null : 'title_too_long';
  const length = oneLine(text).length;
  return length < SECTION_MIN || length > SECTION_MAX ? 'text_length' : null;
}

export function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function sectionHtml(text: string): string {
  return text.split(/\n\s*\n/).map(oneLine).filter(Boolean).map((p) => `<p>${escapeText(p)}</p>`).join('');
}

const ENTITIES: Readonly<Record<string, string>> = { '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };

/** Text of a piece of HTML, tables left out. */
export function plainText(html: string): string {
  return oneLine(html.replace(/<table[\s\S]*?<\/table>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&(?:nbsp|lt|gt|quot|#39|amp);/g, (e) => ENTITIES[e]));
}

export interface Section {
  heading: string;
  /** Text up to the next h2. */
  text: string;
  /** Token index after the closing h2 tag. */
  at: number;
}

export function sections(html: string): Section[] {
  const tokens = tokenize(html);
  const marks: Array<{ open: number; close: number }> = [];
  tokens.forEach((t, i) => {
    if (t.type !== 'tag' || t.name !== 'h2') return;
    if (!t.closing) marks.push({ open: i, close: -1 });
    else if (marks.length > 0 && marks[marks.length - 1].close < 0) marks[marks.length - 1].close = i;
  });
  const closed = marks.filter((m) => m.close > 0);
  return closed.map((m, n) => ({
    heading: plainText(serialize(tokens.slice(m.open + 1, m.close))),
    text: plainText(serialize(tokens.slice(m.close + 1, closed[n + 1]?.open ?? tokens.length))),
    at: m.close + 1,
  }));
}

/** The body with the paragraph as the first one under the heading; null when the heading is gone. */
export function addUnderHeading(html: string, heading: string, paragraph: string): string | null {
  const s = sections(html).find((x) => x.heading === heading);
  if (!s) return null;
  const tokens = tokenize(html);
  return serialize(tokens.slice(0, s.at)) + paragraph + serialize(tokens.slice(s.at));
}
