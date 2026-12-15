// The outbound-link validator (SEO work order 2026-12-15, Phase 2.4 item 5). Runs on save and in the nightly pass.
//
//   validateOutboundLinks(html, pool)   the rule breaks of an article body, empty when it may be saved
//
// Rules checked
//   - every external href sits on <a data-link="src:ID"> and ID is a pool entry that may be linked (active or
//     blocked_check); a hand-written external address is refused
//   - at most two source links in an article, never the same entry twice
//   - none in the first paragraph, none in a heading, at most one per paragraph (p, li, td, figcaption, blockquote)
// Internal links are not checked here: compileLinks computes them and never writes an external address for them.

import { attr, tokenize } from './html-tokens';
import { parseRef, type PoolEntry } from './links';

export interface OutboundError {
  problem: 'hand_written_external' | 'unknown_source' | 'source_not_linkable' | 'too_many_sources' | 'same_source_twice' | 'source_in_first_paragraph' | 'source_in_heading' | 'two_sources_in_paragraph';
  /** pool id or address (no article text) */
  detail: string;
}

export const MAX_SOURCES = 2;
const BLOCKS = new Set(['p', 'li', 'td', 'th', 'figcaption', 'blockquote', 'dd']);
const HEADING = /^h[1-6]$/;
const OWN_SITE = /^https?:\/\/(www\.)?micronshub\.eu(\/|$)/i;

export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href) && !OWN_SITE.test(href);
}

export function validateOutboundLinks(html: string, pool: (id: string) => PoolEntry | null): OutboundError[] {
  const errors: OutboundError[] = [];
  const seenIds = new Set<string>();
  let sources = 0;
  let headingDepth = 0;
  let blockDepth = 0;
  let blockIndex = -1; // index of the current outermost block
  let firstParagraph = -1;
  const perBlock = new Map<number, number>();
  for (const t of tokenize(html)) {
    if (t.type !== 'tag') continue;
    if (HEADING.test(t.name)) headingDepth += t.closing ? -1 : t.selfClosing ? 0 : 1;
    if (BLOCKS.has(t.name) && !t.selfClosing) {
      if (!t.closing) {
        if (blockDepth === 0) {
          blockIndex++;
          if (firstParagraph === -1 && t.name === 'p') firstParagraph = blockIndex;
        }
        blockDepth++;
      } else if (blockDepth > 0) blockDepth--;
    }
    if (t.name !== 'a' || t.closing) continue;
    const href = attr(t.raw, 'href') ?? '';
    const ref = parseRef(attr(t.raw, 'data-link') ?? '');
    const isSource = ref?.kind === 'src';
    if (!isSource) {
      if (isExternalHref(href)) errors.push({ problem: 'hand_written_external', detail: href });
      continue;
    }
    const id = ref.id;
    const entry = pool(id);
    if (!entry) errors.push({ problem: 'unknown_source', detail: id });
    else if (entry.status !== 'active' && entry.status !== 'blocked_check') errors.push({ problem: 'source_not_linkable', detail: id });
    sources++;
    if (seenIds.has(id)) errors.push({ problem: 'same_source_twice', detail: id });
    seenIds.add(id);
    if (headingDepth > 0) errors.push({ problem: 'source_in_heading', detail: id });
    if (blockDepth > 0) {
      if (blockIndex === firstParagraph) errors.push({ problem: 'source_in_first_paragraph', detail: id });
      const n = (perBlock.get(blockIndex) ?? 0) + 1;
      perBlock.set(blockIndex, n);
      if (n === 2) errors.push({ problem: 'two_sources_in_paragraph', detail: id });
    }
  }
  if (sources > MAX_SOURCES) errors.push({ problem: 'too_many_sources', detail: String(sources) });
  return errors;
}

/**
 * The body with every source link the rules do not allow turned into plain text, in document order: a link is kept
 * when its entry is linkable, not used before, not in a heading or the first paragraph, alone in its paragraph and
 * among the first two kept. Hand-written external links become plain text too. validateOutboundLinks() of the result
 * is empty. Returns the body and the number of links removed.
 */
export function pruneSourceLinks(html: string, pool: (id: string) => PoolEntry | null): { html: string; removed: number } {
  const out: string[] = [];
  const dropStack: boolean[] = [];
  const kept = new Set<string>();
  const blockHasSource = new Set<number>();
  let removed = 0;
  let headingDepth = 0;
  let blockDepth = 0;
  let blockIndex = -1;
  let firstParagraph = -1;
  for (const t of tokenize(html)) {
    if (t.type !== 'tag') {
      out.push(t.type === 'text' ? t.value : t.raw);
      continue;
    }
    if (HEADING.test(t.name)) headingDepth += t.closing ? -1 : t.selfClosing ? 0 : 1;
    if (BLOCKS.has(t.name) && !t.selfClosing) {
      if (!t.closing) {
        if (blockDepth === 0) {
          blockIndex++;
          if (firstParagraph === -1 && t.name === 'p') firstParagraph = blockIndex;
        }
        blockDepth++;
      } else if (blockDepth > 0) blockDepth--;
    }
    if (t.name !== 'a') {
      out.push(t.raw);
      continue;
    }
    if (t.closing) {
      if (!(dropStack.pop() ?? false)) out.push(t.raw);
      continue;
    }
    const ref = parseRef(attr(t.raw, 'data-link') ?? '');
    let drop = false;
    if (ref?.kind === 'src') {
      const entry = pool(ref.id);
      const linkable = !!entry && (entry.status === 'active' || entry.status === 'blocked_check');
      const inBlock = blockDepth > 0;
      drop =
        !linkable ||
        kept.has(ref.id) ||
        kept.size >= MAX_SOURCES ||
        headingDepth > 0 ||
        (inBlock && (blockIndex === firstParagraph || blockHasSource.has(blockIndex)));
      if (!drop) {
        kept.add(ref.id);
        if (inBlock) blockHasSource.add(blockIndex);
      }
    } else {
      drop = isExternalHref(attr(t.raw, 'href') ?? '');
    }
    if (drop) removed++;
    if (!t.selfClosing) dropStack.push(drop);
    if (!drop) out.push(t.raw);
  }
  return { html: out.join(''), removed };
}
