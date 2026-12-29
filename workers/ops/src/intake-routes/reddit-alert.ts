// Route reddit_alert (roadmap WP 6.5): a keyword-alert mail (F5Bot and similar services). Each Reddit thread it names
// becomes a row of the leads table, scored like the collector's rows. The drafted reply comes later (src/reddit-replies/).
//
// Rules
//   - Behind value.alert_mail of agent.growth.reddit (seeded false); off or mode 'shadow': the mail is only stored.
//   - Reddit is never called and no link of the mail is ever opened. A tracking link is resolved from the address it
//     carries in its own parameters (or path); one that carries none is not used.
//   - Of a link only the id of the thread is kept (https, host reddit.com or below it). Every address we store or show is
//     built from that id, so no text of the sender stands in it.
//   - One lead per thread: external_id is the id the collector stores, so a thread found both ways is one row, whichever
//     came first (a comment counts as its thread).
//   - Title and excerpt are mail text: cut, without addresses and control characters, shown as text only. The author is
//     not kept.
//   - A thread that matches none of our own keywords is stored as 'low': the owner's alert keyword did match.
//   - Entries that name Reddit but no usable address, and what lies above the limits below, are counted as unread: the mail stays
//     visible to a person. A mail without any thread is "not readable" (needs review).
//   - Links with the same text ("View post") are matched with their lines by position, and only when there are as many
//     lines as links. A button ends the entry above it. Text between two threads that may belong to either is given to
//     neither where possible. A thread without a title or with text placed by such a guess counts as unread.
//   - A match in a comment is marked: its excerpt is the comment, the post itself is not known (COMMENT_NOTE).
//   - The mail is untrusted and read before its sender is checked: each line is cut before any pattern sees it, so the
//     time grows with the length only.
// Layouts, ALL UNVERIFIED (24 December 2026): no real mail was available. F5Bot's heading and "Reddit Posts (/r/x/): title"
// follow descriptions on the web; the services do not publish their format. Other services (Syften, KWatch, Google Alerts)
// are read by what any alert must have: a linked title, or a title followed by its address.

import { plainPostText } from '../../../shared/src/business/post-text';
import { readFlag } from '../agents/flags';
import { loadKeywords, matchKeywords } from '../collectors/keywords';
import { DbError, type Db } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { RouteHandler, RouteMail } from './handlers';

export const REDDIT_ALERT_FLAG = 'agent.growth.reddit' as const;
export const MAX_POSTS = 50;
const MAX_TEXT = 200_000;
const MAX_LINES = 5_000;
const MAX_LINE = 4_000;
/** htmlLinks() reads this many links of a mail; more may be missing. */
const LINKS_READ = 200;
const MAX_URL = 4_000;
const MAX_PARAMS = 20;
const MAX_DEPTH = 3;
const TITLE_MAX = 300;
const EXCERPT_MAX = 1_000;
/** Text lines kept per entry. */
const MAX_BODY = 40;
const THREAD_ID = /^[a-z0-9]{4,12}$/;
/** Starts leads.body when the alert matched a comment. */
export const COMMENT_NOTE = '[A comment in the thread; the post itself is not known]';
const SUBREDDIT = /^[A-Za-z0-9_]{2,24}$/;

export type AlertLayout = 'f5bot' | 'linked_title' | 'title_and_address';

export interface AlertPost {
  thread_id: string;
  subreddit: string | null;
  title: string | null;
  excerpt: string | null;
  keyword: string | null;
  /** The match was a comment: excerpt is its text, not that of the post. */
  comment: boolean;
}

export interface AlertReading {
  layout: AlertLayout;
  posts: AlertPost[];
  /** Reddit entries that are not in posts, have no title, or have a text that may belong to another entry. */
  unread: number;
}

export interface Thread {
  id: string;
  subreddit: string | null;
  /** The link leads to a comment of the thread. */
  comment: boolean;
}

/** The address of a thread, built from its id alone. */
export function threadUrl(id: string): string | null {
  return THREAD_ID.test(id) ? `https://www.reddit.com/comments/${id}/` : null;
}

function parseUrl(href: string): URL | null {
  if (href.length > MAX_URL) return null;
  try {
    const url = new URL(href);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

/** The addresses a link carries: parameter values, and a path segment that is an encoded address. */
function carried(url: URL): string[] {
  const out: string[] = [];
  let n = 0;
  for (const value of url.searchParams.values()) {
    if (++n > MAX_PARAMS) break;
    out.push(value);
  }
  for (const segment of url.pathname.split('/').slice(0, MAX_PARAMS)) {
    if (!/^https(?::|%3a)%2f%2f/i.test(segment)) continue;
    try {
      out.push(decodeURIComponent(segment));
    } catch {
      // a broken escape names no address
    }
  }
  return out;
}

/** The Reddit thread a link leads to, read from the link itself; null when it names none or more than one. */
export function threadOf(href: string, depth = 0): Thread | null {
  let url = parseUrl(href);
  if (!url && depth > 0 && /^https%3a%2f%2f/i.test(href)) {
    try {
      url = parseUrl(decodeURIComponent(href));
    } catch {
      return null;
    }
  }
  if (!url) return null;
  if (/^(?:[a-z0-9-]+\.)*reddit\.com$/.test(url.hostname)) {
    const m = /^\/(?:r\/([^/]+)\/)?comments\/([^/]+)(?:\/[^/]*\/([a-z0-9]{4,12})(?=\/|$)|\/|$)/i.exec(url.pathname);
    const id = m?.[2].toLowerCase() ?? '';
    if (m && THREAD_ID.test(id) && (m[1] === undefined || SUBREDDIT.test(m[1]))) return { id, subreddit: m[1] ?? null, comment: m[3] !== undefined };
  }
  if (depth >= MAX_DEPTH) return null;
  let found: Thread | null = null;
  for (const inner of carried(url)) {
    const t = threadOf(inner, depth + 1);
    if (!t) continue;
    if (found && found.id !== t.id) return null;
    found ??= t;
  }
  return found;
}

const URL_IN_TEXT = /https?:\/\/[^\s<>"'()[\]]+/gi;
/** F5Bot: Reddit Posts (/r/example/): 'Title' */
const HEADING = /^[\s*•-]*Reddit (Posts?|Comments?)\s*\(\s*\/?r\/([A-Za-z0-9_]{2,24})\/?\s*\)\s*:?\s*(.*)$/i;
const KEYWORD = /^[\s*•-]*Keyword\s*:\s*["'“”]?(.{1,80}?)["'“”]?$/i;
/** Link texts that are no title. */
const BUTTON = /^(?:view|open|read|see|go to|visit|show|click|reply|link)\b.{0,40}$/i;

function clean(text: string, max: number): string | null {
  const t = text
    .slice(0, max * 4)
    .replace(URL_IN_TEXT, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /[\p{L}\p{N}]/u.test(t) ? t.slice(0, max).trim() : null;
}

function cleanTitle(text: string): string | null {
  const t = clean(text.replace(HEADING, '$3'), TITLE_MAX)?.replace(/^['"“‘\s:|–—-]+|['"”’\s:|–—-]+$/g, '') ?? '';
  return t.length >= 4 && !BUTTON.test(t) ? t : null;
}

/** An address found in running text, without the punctuation behind it. */
function unpunctuated(url: string): string {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  return url.slice(0, end);
}

/** The lines of the text with single spaces, each at most MAX_LINE characters; cut = an address may have been left out. */
function linesOf(text: string): { lines: string[]; cut: boolean } {
  let cut = text.length > MAX_TEXT;
  let read = text;
  if (cut) {
    // The last line may end inside an address.
    read = text.slice(0, MAX_TEXT);
    const end = read.lastIndexOf('\n');
    if (end > 0) read = read.slice(0, end);
  }
  const lines = read.split(/\r?\n/, MAX_LINES).map((raw) => {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (line.length <= MAX_LINE) return line;
    const end = Math.max(line.lastIndexOf(' ', MAX_LINE), 0);
    if (/https?:/i.test(line.slice(end))) cut = true;
    return line.slice(0, end);
  });
  return { lines, cut: cut || lines.length >= MAX_LINES };
}

/** The links of the mail by their text, in the order of the mail (null = the link names no thread). */
type LinksByText = Map<string, { threads: Array<Thread | null>; hrefs: Set<string> }>;

/** "View post" and the like: known words, or a short text that stands on several different links. */
function isButton(text: string, byText: LinksByText): boolean {
  return BUTTON.test(text) || ((byText.get(text)?.hrefs.size ?? 0) > 1 && text.split(' ').length <= 3);
}

/** Pure: what an alert mail names, or null when it names no thread. */
export function readRedditAlert(mail: Pick<RouteMail, 'text' | 'links'>): AlertReading | null {
  const posts = new Map<string, AlertPost>();
  const over = new Set<string>();
  const add = (t: Thread, p: Partial<Omit<AlertPost, 'thread_id'>>): void => {
    const old = posts.get(t.id);
    if (!old && posts.size >= MAX_POSTS) {
      over.add(t.id);
      return;
    }
    // The text of the post counts more than that of a comment in the same thread.
    const better = old?.comment === true && p.comment === false && Boolean(p.excerpt);
    const takes = !old || better || (!old.excerpt && Boolean(p.excerpt));
    posts.set(t.id, {
      thread_id: t.id,
      subreddit: old?.subreddit ?? t.subreddit ?? p.subreddit ?? null,
      title: old?.title ?? p.title ?? null,
      excerpt: (takes ? p.excerpt : old?.excerpt) ?? null,
      keyword: old?.keyword ?? p.keyword ?? null,
      comment: (takes ? p.comment : old?.comment) ?? false,
    });
  };

  const { lines, cut } = linesOf(mail.text);
  const byText: LinksByText = new Map();
  const links: Array<{ thread: Thread; text: string }> = [];
  for (const l of mail.links) {
    const thread = threadOf(l.href);
    const text = l.text.replace(/\s+/g, ' ').trim();
    if (thread) links.push({ thread, text });
    if (!text) continue;
    const same = byText.get(text) ?? { threads: [], hrefs: new Set<string>() };
    same.threads.push(thread);
    same.hrefs.add(l.href);
    byText.set(text, same);
  }
  const linesWith = new Map<string, number>();
  for (const line of lines) if (byText.has(line)) linesWith.set(line, (linesWith.get(line) ?? 0) + 1);
  const used = new Map<string, number>();
  /** The thread behind a line that is a link; null = none, or not certain which one. */
  const threadOfLine = (line: string): Thread | null => {
    const all = byText.get(line)?.threads;
    if (!all) return null;
    if (all.every((t) => t?.id === all[0]?.id)) return all[0];
    if (all.length !== linesWith.get(line)) return null;
    const n = used.get(line) ?? 0;
    used.set(line, n + 1);
    return all[n];
  };

  // The text, line by line: an entry starts at its heading, at its linked title, or at its address, or ends at its button.
  type Entry = { thread: Thread | null; subreddit: string | null; title: string | null; body: string[]; keyword: string | null; comment: boolean; headed: boolean };
  const entries: Entry[] = [];
  const doubtful = new Set<string>();
  let keyword: string | null = null;
  let current: Entry | null = null;
  let lastId: string | null = null;
  let headings = 0;
  /** Text lines since the last entry began or ended; between = they stand behind another entry. */
  let loose: string[] = [];
  let between = false;
  /** The first address had one line above it: titles stand above addresses, texts below. */
  let titleAbove: boolean | null = null;
  const start = (e: Partial<Entry>): Entry => {
    current = { thread: null, subreddit: null, title: null, body: [], keyword, comment: e.thread?.comment ?? false, headed: false, ...e };
    entries.push(current);
    lastId = current.thread?.id ?? null;
    loose = [];
    between = true;
    return current;
  };
  const end = (): void => {
    current = null;
    loose = [];
    between = true;
  };
  for (const line of lines) {
    if (line === '') continue;
    const kw = KEYWORD.exec(line);
    if (kw) {
      end();
      keyword = clean(kw[1], 60);
      lastId = null;
      between = false;
      continue;
    }
    const heading = HEADING.exec(line);
    const urls = line.match(URL_IN_TEXT) ?? [];
    const thread = threadOfLine(line) ?? urls.map((u) => threadOf(unpunctuated(u))).find((t) => t !== null) ?? null;
    if (heading) {
      headings++;
      start({ subreddit: heading[2], title: cleanTitle(line), thread, comment: /^c/i.test(heading[1]) || (thread?.comment ?? false), headed: true });
      continue;
    }
    const open = current as Entry | null;
    const button = byText.has(line) && isButton(line, byText);
    if (thread) {
      // The address under a heading belongs to it; another thread in the text below is only mentioned there.
      if (open?.headed) {
        if (!open.thread) {
          open.thread = thread;
          open.comment ||= thread.comment;
        }
        continue;
      }
      if (lastId === thread.id) {
        if (button && open && open.body.length > 0) end();
        continue;
      }
      const own = button ? null : cleanTitle(line);
      if (own) {
        start({ thread, title: own });
      } else if (button && !open) {
        // Title and text stand above the button.
        const at = loose.findIndex((l) => cleanTitle(l) !== null);
        if (between && loose.length > 1) doubtful.add(thread.id);
        start({ thread, title: at < 0 ? null : cleanTitle(loose[at]), body: at < 0 ? [] : loose.slice(at + 1) });
        end();
      } else {
        // The line right above belongs to this thread; the lines before it may belong to either.
        const above = loose.at(-1);
        titleAbove ??= loose.length === 1;
        if (open && above !== undefined) {
          if (loose.length > 1 || button) {
            doubtful.add(thread.id);
            if (open.thread) doubtful.add(open.thread.id);
          }
          open.body = titleAbove && !button ? open.body.slice(0, -1) : [];
        } else if (between && loose.length > 1) doubtful.add(thread.id);
        start({ thread, title: above === undefined ? null : cleanTitle(above) });
        if (button) end();
      }
      continue;
    }
    // Another source of the same service (Hacker News, Lobsters), or its button, ends the entry.
    if (button || /^(?:Hacker\s?News|HN|Lobsters)\b/i.test(line)) {
      if (!open?.headed || !button) end();
      continue;
    }
    if (urls.length > 0) {
      between = true;
      continue;
    }
    if (loose.length < MAX_BODY) loose.push(line);
    else loose[MAX_BODY - 1] = line;
    if (open && open.body.length < MAX_BODY) open.body.push(line);
  }

  // A mail longer than what was read may name more.
  let nameless = cut || mail.links.length >= LINKS_READ ? 1 : 0;
  for (const e of entries) {
    if (e.thread) add(e.thread, { subreddit: e.subreddit, title: e.title, excerpt: clean(e.body.join(' '), EXCERPT_MAX), keyword: e.keyword, comment: e.comment });
    else nameless++;
  }
  for (const { thread, text } of links) {
    const heading = HEADING.exec(text);
    add(thread, { title: isButton(text, byText) ? null : cleanTitle(text), subreddit: heading?.[2] ?? null, comment: thread.comment || /^c/i.test(heading?.[1] ?? '') });
  }
  for (const p of posts.values()) if (!p.title) doubtful.add(p.thread_id);
  for (const id of over) doubtful.delete(id);
  if (posts.size === 0) return null;
  return { layout: headings > 0 ? 'f5bot' : links.length > 0 ? 'linked_title' : 'title_and_address', posts: [...posts.values()], unread: nameless + over.size + doubtful.size };
}

/** The posts of inbound_emails.parsed, checked again. */
function postsOf(parsed: Record<string, unknown>): AlertPost[] {
  const list = Array.isArray(parsed.posts) ? parsed.posts.slice(0, MAX_POSTS) : [];
  const text = (v: unknown): string | null => (typeof v === 'string' && v ? plainPostText(v) : null);
  return list.flatMap((p: Record<string, unknown> | null) => {
    const id = text(p?.thread_id);
    if (!p || !id || !THREAD_ID.test(id)) return [];
    const sub = text(p.subreddit);
    return [{ thread_id: id, subreddit: sub && SUBREDDIT.test(sub) ? sub : null, title: text(p.title), excerpt: text(p.excerpt), keyword: text(p.keyword), comment: p.comment === true }];
  });
}

/** Lead rows for the threads that are not in the table yet; safe to run twice. */
export async function storeRedditLeads(db: Db, posts: readonly AlertPost[]): Promise<{ created: number; known: number }> {
  if (posts.length === 0) return { created: 0, known: 0 };
  const ids = posts.map((p) => p.thread_id);
  const known = new Set<string>();
  for (const column of ['external_id', 'source_id'] as const) {
    const rows = await db.select<Record<string, unknown>>('leads', { columns: column, filters: [['source', 'eq', 'reddit'], [column, 'in', ids]], limit: 1000 });
    for (const r of rows) known.add(String(r[column]));
  }
  const fresh = posts.filter((p) => !known.has(p.thread_id));
  const keywords = fresh.length > 0 ? await loadKeywords(db) : [];
  let created = 0;
  for (const p of fresh) {
    const m = matchKeywords(`${p.title ?? ''} ${p.excerpt ?? ''}`, keywords, 'reddit');
    const score = m.score === 'noise' ? 'low' : m.score;
    const url = threadUrl(p.thread_id);
    try {
      const inserted = await db.insert('leads', {
        source: 'reddit',
        external_id: p.thread_id,
        source_id: p.thread_id,
        source_url: url,
        url,
        subreddit: p.subreddit ? `r/${p.subreddit}` : null,
        title: p.title ?? 'Reddit thread (the alert mail names no title)',
        body: p.comment ? `${COMMENT_NOTE}${p.excerpt ? `\n${p.excerpt}` : ''}` : p.excerpt,
        lead_score: score,
        auto_score: score,
        matched_keywords: m.matched.length > 0 || !p.keyword ? m.matched : [p.keyword],
        matched_categories: m.categories,
      }, { onConflict: ['source_url'], ignoreDuplicates: true, returning: 'id' });
      created += inserted.length;
    } catch (e) {
      // The collector stored the same thread meanwhile (unique source and external_id).
      if (!(e instanceof DbError) || e.code !== '23505') throw e;
    }
  }
  return { created, known: posts.length - created };
}

/** True while alert mails are used: flag on, value.alert_mail true, mode not 'shadow'. */
export function alertMailOn(flag: { enabled: boolean; mode: string; value: Record<string, unknown> }): boolean {
  return flag.enabled && flag.mode !== 'shadow' && flag.value.alert_mail === true;
}

export const redditAlert: RouteHandler = {
  informs: true,
  enabled: async (env: OpsEnv, tenantId: string) => alertMailOn(await readFlag(env, REDDIT_ALERT_FLAG, tenantId)),
  parse(mail) {
    const r = readRedditAlert(mail);
    return r && { parsed: { ...r, layout_verified: false }, count: r.posts.length, what: 'Reddit posts', unread: r.unread };
  },
  apply: (db, parsed) => storeRedditLeads(db, postsOf(parsed)),
};
