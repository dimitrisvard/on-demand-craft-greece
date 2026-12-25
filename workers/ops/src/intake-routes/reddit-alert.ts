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
// Layouts, ALL UNVERIFIED (24 December 2026): no real mail was available. F5Bot's heading and "Reddit Posts (/r/x/): title"
// follow descriptions on the web; the services do not publish their format. Other services (Syften, KWatch, Google Alerts)
// are read by what any alert must have: a linked title, or a title followed by its address.

import { readFlag } from '../agents/flags';
import { loadKeywords, matchKeywords } from '../collectors/keywords';
import { DbError, type Db } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { RouteHandler, RouteMail } from './handlers';

export const REDDIT_ALERT_FLAG = 'agent.growth.reddit' as const;
export const MAX_POSTS = 50;
const MAX_TEXT = 200_000;
const MAX_LINES = 5_000;
/** htmlLinks() reads this many links of a mail; more may be missing. */
const LINKS_READ = 200;
const MAX_URL = 4_000;
const MAX_PARAMS = 20;
const MAX_DEPTH = 3;
const TITLE_MAX = 300;
const EXCERPT_MAX = 1_000;
const THREAD_ID = /^[a-z0-9]{4,12}$/;
const SUBREDDIT = /^[A-Za-z0-9_]{2,24}$/;

export type AlertLayout = 'f5bot' | 'linked_title' | 'title_and_address';

export interface AlertPost {
  thread_id: string;
  subreddit: string | null;
  title: string | null;
  excerpt: string | null;
  keyword: string | null;
}

export interface AlertReading {
  layout: AlertLayout;
  posts: AlertPost[];
  /** Reddit entries of the mail that are not in posts. */
  unread: number;
}

export interface Thread {
  id: string;
  subreddit: string | null;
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
    const m = /^\/(?:r\/([^/]+)\/)?comments\/([^/]+)(?:\/|$)/i.exec(url.pathname);
    const id = m?.[2].toLowerCase() ?? '';
    if (m && THREAD_ID.test(id) && (m[1] === undefined || SUBREDDIT.test(m[1]))) return { id, subreddit: m[1] ?? null };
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
const HEADING = /^[\s*•-]*Reddit (?:Posts?|Comments?)\s*\(\s*\/?r\/([A-Za-z0-9_]{2,24})\/?\s*\)\s*:?\s*(.*)$/i;
const KEYWORD = /^[\s*•-]*Keyword\s*:\s*["'“”]?(.{1,80}?)["'“”]?\s*$/i;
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
  const t = clean(text.replace(HEADING, '$2'), TITLE_MAX)?.replace(/^['"“‘\s:|–—-]+|['"”’\s:|–—-]+$/g, '') ?? '';
  return t.length >= 4 && !BUTTON.test(t) ? t : null;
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
    posts.set(t.id, {
      thread_id: t.id,
      subreddit: old?.subreddit ?? t.subreddit ?? p.subreddit ?? null,
      title: old?.title ?? p.title ?? null,
      excerpt: old?.excerpt ?? p.excerpt ?? null,
      keyword: old?.keyword ?? p.keyword ?? null,
    });
  };

  const lines = mail.text.slice(0, MAX_TEXT).split(/\r?\n/, MAX_LINES).map((l) => l.trim());
  const linked = new Map<string, Thread>();
  const links: Array<{ thread: Thread; title: string | null; subreddit: string | null }> = [];
  for (const l of mail.links) {
    const thread = threadOf(l.href);
    if (!thread) continue;
    const text = l.text.replace(/\s+/g, ' ').trim();
    if (text && !linked.has(text)) linked.set(text, thread);
    links.push({ thread, title: cleanTitle(text), subreddit: HEADING.exec(text)?.[1] ?? null });
  }

  // The text, line by line: an entry starts at its heading, at its linked title, or at its address.
  type Entry = { thread: Thread | null; subreddit: string | null; title: string | null; body: string[]; keyword: string | null };
  const entries: Entry[] = [];
  let keyword: string | null = null;
  let current: Entry | null = null;
  let headings = 0;
  const start = (e: Partial<Entry>): Entry => {
    current = { thread: null, subreddit: null, title: null, body: [], keyword, ...e };
    entries.push(current);
    return current;
  };
  lines.forEach((line, i) => {
    if (line === '') return;
    const kw = KEYWORD.exec(line);
    if (kw) {
      keyword = clean(kw[1], 60);
      current = null;
      return;
    }
    const heading = HEADING.exec(line);
    const urls = line.match(URL_IN_TEXT) ?? [];
    const thread = linked.get(line) ?? urls.map((u) => threadOf(u.replace(/[.,;:!?]+$/, ''))).find((t) => t !== null) ?? null;
    if (heading) {
      headings++;
      start({ subreddit: heading[1], title: cleanTitle(line), thread });
      return;
    }
    if (thread) {
      const open = current as Entry | null;
      if (open?.thread?.id === thread.id) return;
      // The address under a heading belongs to it.
      if (open && !open.thread) {
        open.thread = thread;
        return;
      }
      const before = i > 0 && !(lines[i - 1].match(URL_IN_TEXT)) && !KEYWORD.test(lines[i - 1]) ? lines[i - 1] : '';
      const own = cleanTitle(line);
      const title = own ?? cleanTitle(before);
      // That line was taken for the end of the entry above.
      if (!own && title && open && open.body.at(-1) === before) open.body.pop();
      start({ thread, title });
      return;
    }
    const open = current as Entry | null;
    if (open && urls.length === 0 && open.body.length < 40) open.body.push(line);
    // Another source of the same service (Hacker News, Lobsters) ends the entry.
    if (/^(?:Hacker\s?News|HN|Lobsters)\b/i.test(line)) {
      open?.body.pop();
      current = null;
    }
  });

  // A mail longer than what was read may name more.
  let nameless = mail.text.length > MAX_TEXT || lines.length >= MAX_LINES || mail.links.length >= LINKS_READ ? 1 : 0;
  for (const e of entries) {
    if (e.thread) add(e.thread, { subreddit: e.subreddit, title: e.title, excerpt: clean(e.body.join(' '), EXCERPT_MAX), keyword: e.keyword });
    else nameless++;
  }
  for (const l of links) add(l.thread, { title: l.title, subreddit: l.subreddit });
  if (posts.size === 0) return null;
  return { layout: headings > 0 ? 'f5bot' : links.length > 0 ? 'linked_title' : 'title_and_address', posts: [...posts.values()], unread: nameless + over.size };
}

/** The posts of inbound_emails.parsed, checked again. */
function postsOf(parsed: Record<string, unknown>): AlertPost[] {
  const list = Array.isArray(parsed.posts) ? parsed.posts.slice(0, MAX_POSTS) : [];
  const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
  return list.flatMap((p: Record<string, unknown> | null) => {
    const id = text(p?.thread_id);
    if (!p || !id || !THREAD_ID.test(id)) return [];
    const sub = text(p.subreddit);
    return [{ thread_id: id, subreddit: sub && SUBREDDIT.test(sub) ? sub : null, title: text(p.title), excerpt: text(p.excerpt), keyword: text(p.keyword) }];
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
        body: p.excerpt,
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
