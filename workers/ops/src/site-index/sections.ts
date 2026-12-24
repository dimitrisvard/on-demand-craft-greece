// Splits the HTML of a page into the sections of the search index (roadmap WP 3.1).
//
//   sectionsOf(html)   [{heading, text}] in reading order; heading '' = the text before the first H2
//
// Rules
//   - A new section starts at every H2; H3 and H4 stay in the text as a line of their own. A long part is cut at a
//     line, soon after a sub-heading where there is one, at SECTION_CHARS characters; a line that is longer by itself
//     (a long paragraph) is cut at the end of a sentence.
//   - A table row is one line ("a | b | c"). A part that starts in the middle of a table repeats the table's head row,
//     so a value never stands without its column.
//   - Left out: <nav> (breadcrumbs, site links), <script>, <style>, <svg>, the legal line under the site links, a
//     <section> without an id (the "Request a quote" block at the end of the rendered pages) and a part that is
//     mostly link text (lists of related pages); a line that is only a link, outside of tables: they answer no question.
//   - The H1 is the page title, not part of the text. A part under MIN_CHARS joins the part before it in the same H2.
//   - Time grows with the length of the HTML only (one pass over the tokens).

import { attr, tokenize } from '../../../shared/src/content/html-tokens';
import { decodeEntities } from '../mail-in/parse';

/** Longest text of a section. */
export const SECTION_CHARS = 1500;
/** A section that reached this length ends before the next sub-heading. */
const SOFT_CHARS = 900;
const MIN_CHARS = 200;
/** A part with at least this share of link text is a list of links. */
const LINK_SHARE = 0.6;
/** A line with this share of link text is a button or a list entry. */
const LINK_LINE = 0.9;

export interface Section {
  heading: string;
  text: string;
}

interface Line {
  text: string;
  /** Characters of the line inside <a>. */
  linked: number;
  sub?: true;
  /** The head row of the table the line belongs to. */
  head?: string;
}

const SKIPPED = new Set(['nav', 'script', 'style', 'svg', 'template', 'noscript']);
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr',
  'blockquote', 'pre', 'figure', 'figcaption', 'details', 'summary', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'hr']);

const clean = (s: string): string => decodeEntities(s).replace(/\s+/g, ' ').trim();

/** A line longer than `max` in pieces that end with a sentence, else with a word. */
function cutLine(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const part = rest.slice(0, max);
    const sentence = Math.max(part.lastIndexOf('. '), part.lastIndexOf('! '), part.lastIndexOf('? '), part.lastIndexOf('; '));
    const space = part.lastIndexOf(' ');
    const at = sentence > max / 3 ? sentence + 1 : space > 0 ? space : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

function pack(heading: string, all: readonly Line[]): Section[] {
  const lines = all.filter((l) => l.sub || l.head || l.linked < l.text.length * LINK_LINE);
  const total = lines.reduce((n, l) => n + l.text.length, 0);
  if (total === 0 || lines.reduce((n, l) => n + l.linked, 0) >= total * LINK_SHARE) return [];
  const parts: string[] = [];
  let part = '';
  const add = (l: Line, text: string): void => {
    if (part && (part.length + 1 + text.length > SECTION_CHARS || (l.sub && part.length >= SOFT_CHARS))) {
      parts.push(part);
      part = '';
    }
    if (!part && l.head && l.head !== text && l.head.length + text.length < SECTION_CHARS) part = l.head;
    part = part ? `${part}\n${text}` : text;
  };
  for (const l of lines) for (const text of cutLine(l.text, SECTION_CHARS)) add(l, text);
  if (part) {
    const last = parts.length - 1;
    if (last >= 0 && part.length < MIN_CHARS) parts[last] += `\n${part}`;
    else parts.push(part);
  }
  return parts.map((text) => ({ heading, text }));
}

export function sectionsOf(html: string): Section[] {
  const out: Section[] = [];
  let heading = '';
  let lines: Line[] = [];
  let text = '';
  let linked = 0;
  let link = false;
  /** Name of the skipped element and how deep it is nested in itself. */
  let skip: { name: string; depth: number } | null = null;
  let title: 'h1' | 'h2' | null = null;
  let sub = false;
  let table: { head?: string; row: boolean } | null = null;

  const endLine = (): void => {
    const t = clean(text);
    if (t && t !== '|') {
      const line: Line = { text: t.replace(/ \|$/, ''), linked: Math.min(linked, t.length) };
      if (sub) line.sub = true;
      if (table?.head) line.head = table.head;
      else if (table?.row) table.head = line.text;
      lines.push(line);
    }
    text = '';
    linked = 0;
  };
  const endSection = (): void => {
    endLine();
    out.push(...pack(heading, lines));
    lines = [];
  };

  for (const token of tokenize(html)) {
    if (token.type === 'comment') continue;
    if (token.type === 'text') {
      if (skip) continue;
      text += token.value;
      if (link) linked += clean(token.value).length;
      continue;
    }
    const { name, closing } = token;
    if (skip) {
      if (name === skip.name && !token.selfClosing) skip.depth += closing ? -1 : 1;
      if (skip.depth === 0) skip = null;
      continue;
    }
    if (!closing && !token.selfClosing && (SKIPPED.has(name) || (name === 'section' && attr(token.raw, 'id') === null) || (name === 'p' && attr(token.raw, 'class') === 'legal'))) {
      endLine();
      skip = { name, depth: 1 };
      continue;
    }
    if (name === 'a') link = !closing;
    else if (name === 'h1' || name === 'h2') {
      if (!closing) {
        if (name === 'h2') endSection();
        else endLine();
        title = name;
      } else if (title) {
        if (title === 'h2') heading = clean(text);
        text = '';
        linked = 0;
        title = null;
      }
    } else if (title) {
      if (name === 'br') text += ' ';
    } else if (name === 'td' || name === 'th') {
      if (closing) text += ' | ';
    } else if (table?.row && BLOCKS.has(name) && name !== 'tr' && name !== 'table') {
      text += ' '; // a paragraph or list inside a cell stays in the row
    } else if (BLOCKS.has(name)) {
      endLine();
      if (name === 'table') table = closing ? null : { row: false };
      else if (name === 'tr' && table) table.row = !closing;
      if (name === 'h3' || name === 'h4') sub = !closing;
    }
  }
  endSection();
  return out;
}
