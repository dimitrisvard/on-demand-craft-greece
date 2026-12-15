// The server side of an article save from the dashboard editor (SEO work order 2026-12-15, Phase 2.1 item 2, 2.3
// item 6, 2.4 item 5).
//
//   tableCounts(html)                 <table>, <tr> and cell (<td>, <th>) start tags of a body
//   tablesRemoved(before, after)      what a save would remove, or null when it removes none
//   prepareArticleBody(html, lang, links)
//                                     the body as it is stored: the link pass (legacy anchors to references, addresses
//                                     for the language, spacing around inline elements), then the outbound-link
//                                     validator; errors are returned, never fixed silently
//
// Rules
//   - The editor (ReactQuill) drops tables on re-render (R8). A save that would remove a table, a row or a cell is
//     refused unless the request says the tables were edited on purpose.
//   - The validator does not change the body: a hand-written external link, an unknown source or a third source is
//     reported to the editor, which shows it.

import { tokenize } from '../../../shared/src/content/html-tokens';
import { linkPass } from '../../../shared/src/content/link-pass';
import { validateOutboundLinks, type OutboundError } from '../../../shared/src/content/link-validate';
import type { LinkData } from './link-pass-db';

export interface TableCounts {
  table: number;
  tr: number;
  td: number;
}

export function tableCounts(html: string): TableCounts {
  const c: TableCounts = { table: 0, tr: 0, td: 0 };
  for (const t of tokenize(html)) {
    if (t.type !== 'tag' || t.closing) continue;
    if (t.name === 'table') c.table++;
    else if (t.name === 'tr') c.tr++;
    else if (t.name === 'td' || t.name === 'th') c.td++;
  }
  return c;
}

/** The elements a save would remove (each count is the number lost), or null when none is lost. */
export function tablesRemoved(before: string, after: string): TableCounts | null {
  const a = tableCounts(before);
  const b = tableCounts(after);
  const lost: TableCounts = { table: Math.max(0, a.table - b.table), tr: Math.max(0, a.tr - b.tr), td: Math.max(0, a.td - b.td) };
  return lost.table + lost.tr + lost.td > 0 ? lost : null;
}

export interface PreparedBody {
  html: string;
  converted: number;
  unresolved: number;
  unmapped: string[];
  errors: OutboundError[];
}

export function prepareArticleBody(html: string, lang: string, links: LinkData): PreparedBody {
  const r = linkPass(html, lang, links.ctx, links.index);
  const pool = links.ctx.pool ?? (() => null);
  return { html: r.html, converted: r.converted, unresolved: r.unresolved.length, unmapped: r.unmapped, errors: validateOutboundLinks(r.html, pool) };
}
