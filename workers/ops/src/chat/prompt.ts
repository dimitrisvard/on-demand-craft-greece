// The user turn of the website assistant (roadmap WP 3.2): page sections, conversation and question, each in its own
// delimited block. Everything in it is somebody else's text.
//
// Rules
//   - "<" and ">" of every value become ‹ and ›, so no text can close its block or open another one.
//   - Every part is cut to its number of bytes, and a prompt over PROMPT_MAX_BYTES is refused: the reserved cost of a
//     turn depends on it (settings.ts).
//   - Sections are grouped by page; the model cites the number of the page.

import type { SiteHit } from '../site-index/vectors';
import type { CitedPage } from './output-filter';
import type { AssistantLang } from './texts';
import { HISTORY_MAX_BYTES, PAGES_MAX_BYTES, PROMPT_MAX_BYTES, QUESTION_MAX_BYTES } from './settings';

const UTF8 = new TextEncoder();
export const bytesOf = (s: string): number => UTF8.encode(s).length;

/** The start of a text, at most `max` UTF-8 bytes, never half a character. */
export function clip(s: string, max: number): string {
  if (bytesOf(s) <= max) return s;
  let out = '';
  let used = 0;
  for (const ch of s) {
    used += bytesOf(ch);
    if (used > max) break;
    out += ch;
  }
  return out;
}

/** A value inside a block. */
export const asData = (s: string): string => s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/</g, '‹').replace(/>/g, '›');

export interface PromptPage extends CitedPage {
  url: string;
  title: string;
  lang: string;
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** The pages of the hits, best first, with as many sections as fit. */
export function pagesOf(hits: readonly SiteHit[], max = PAGES_MAX_BYTES): { pages: PromptPage[]; block: string } {
  const pages = new Map<string, PromptPage & { parts: string[] }>();
  let used = 0;
  for (const h of hits) {
    let page = pages.get(h.page);
    const head = page ? '' : `<page n="${pages.size + 1}" language="${asData(h.lang).slice(0, 5)}" title="${asData(h.title).replace(/"/g, "'").slice(0, 200)}">\n</page>\n`;
    const section = asData(`${h.heading ? `${h.heading}\n` : ''}${h.text}`);
    const room = max - used - bytesOf(head) - 1;
    if (room < 200) break;
    const part = clip(section, room);
    used += bytesOf(head) + bytesOf(part) + 1;
    if (!page) {
      page = { n: pages.size + 1, url: h.url, title: h.title, lang: h.lang, text: '', parts: [] };
      pages.set(h.page, page);
    }
    page.parts.push(part);
  }
  const list = [...pages.values()].map(({ parts, ...p }) => ({ ...p, text: parts.join('\n') }));
  const block = list.map((p) => `<page n="${p.n}" language="${asData(p.lang).slice(0, 5)}" title="${asData(p.title).replace(/"/g, "'").slice(0, 200)}">\n${p.text}\n</page>`).join('\n');
  return { pages: list, block };
}

/** The newest messages that fit, oldest first, one JSON object a line. */
function historyBlock(history: readonly HistoryMessage[]): string {
  const lines: string[] = [];
  let used = 0;
  for (const m of [...history].reverse()) {
    const line = asData(JSON.stringify({ from: m.role === 'user' ? 'visitor' : 'assistant', text: clip(m.content, 1_500) }));
    used += bytesOf(line) + 1;
    if (used > HISTORY_MAX_BYTES) break;
    lines.unshift(line);
  }
  return lines.join('\n');
}

const LANGUAGE_NAMES: Readonly<Record<AssistantLang, string>> = {
  en: 'English', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch', pl: 'Polish', pt: 'Portuguese', sv: 'Swedish', da: 'Danish', fi: 'Finnish', nb: 'Norwegian Bokmål', hu: 'Hungarian', cs: 'Czech', el: 'Greek',
};

export function userTurn(p: { block: string; history: readonly HistoryMessage[]; question: string; lang: AssistantLang }): string {
  return [
    `<website_pages>\n${p.block}\n</website_pages>`,
    `<conversation_so_far>\n${historyBlock(p.history)}\n</conversation_so_far>`,
    `<visitor_question>\n${clip(asData(p.question), QUESTION_MAX_BYTES)}\n</visitor_question>`,
    `Answer the question from the pages, in ${LANGUAGE_NAMES[p.lang]}, with the rules of the system prompt.`,
  ].join('\n\n');
}

/** Throws when the prompt is longer than the reserved cost allows. */
export function assertPromptSize(system: string, user: string): void {
  // 200: role names and the frame of the request.
  if (bytesOf(system) + bytesOf(user) + 200 > PROMPT_MAX_BYTES) throw new Error('chat prompt too long');
}
