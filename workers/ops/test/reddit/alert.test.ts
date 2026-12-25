// Roadmap WP 6.5: keyword-alert mails. Links, layouts (all invented, see the header of reddit-alert.ts), the lead rows and
// the duplicate check against the collector's rows on the migrated schema.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { matchKeywords } from '../../src/collectors/keywords';
import { redditLeadRow } from '../../src/collectors/reddit';
import { alertMailOn, COMMENT_NOTE, MAX_POSTS, readRedditAlert, redditAlert, storeRedditLeads, threadOf, threadUrl, type AlertPost } from '../../src/intake-routes/reddit-alert';
import { parseMime } from '../../src/mail-in/parse';
import { agentBindings } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';
import { dbFromEnv } from '../../src/db/factory';

const THREAD = 'https://www.reddit.com/r/example/comments/abc123/slug/';
const enc = encodeURIComponent;

describe('threadOf', () => {
  it.each([
    [THREAD, 'abc123'],
    ['https://old.reddit.com/r/example/comments/ABC123/slug/k9z8y7x/?context=3', 'abc123'],
    ['https://reddit.com/comments/abc123', 'abc123'],
    [`https://f5bot.com/url?u=${enc(THREAD)}&i=1`, 'abc123'],
    [`https://www.google.com/url?rct=j&url=${THREAD}&ct=ga`, 'abc123'],
    [`https://a.example.com/c?x=${enc(`https://b.example.com/r?to=${enc(THREAD)}`)}`, 'abc123'],
    [`https://x.awstrack.example/L0/${enc(THREAD)}/1/0100/sig=1`, 'abc123'],
  ])('%s', (href, id) => expect(threadOf(href)?.id).toBe(id));
  it.each([
    ['http', THREAD.replace('https', 'http')],
    ['http inside', `https://f5bot.com/url?u=${enc(THREAD.replace('https', 'http'))}`],
    ['another host', THREAD.replace('reddit.com', 'reddit.com.evil.example')],
    ['a host that ends alike', THREAD.replace('www.reddit.com', 'notreddit.com')],
    ['the name in the path', 'https://evil.example/www.reddit.com/r/example/comments/abc123/'],
    ['user info', THREAD.replace('https://', 'https://reddit.com@evil.example/')],
    ['a password', THREAD.replace('https://', 'https://a:b@')],
    ['a port', THREAD.replace('reddit.com', 'reddit.com:8443')],
    ['a subreddit only', 'https://www.reddit.com/r/example/'],
    ['a share link', 'https://www.reddit.com/r/example/s/AbCdEf'],
    ['a strange id', 'https://www.reddit.com/comments/abc<script>/'],
    ['two threads', `https://x.example/?a=${enc(THREAD)}&b=${enc(THREAD.replace('abc123', 'def456'))}`],
    ['an opaque tracking link', 'https://click.example.com/f/a/Zm9v~~/AAQ'],
    ['a script', 'javascript:alert(1)'],
    ['too deep', [1, 2, 3, 4].reduce((u) => `https://x.example/?u=${enc(u)}`, THREAD)],
    ['too long', `${THREAD}?x=${'a'.repeat(5000)}`],
  ])('refuses %s', (_n, href) => expect(threadOf(href)).toBeNull());
  it('the address is built from the id alone', () => {
    expect(threadUrl('abc123')).toBe('https://www.reddit.com/comments/abc123/');
    expect(threadUrl('abc123/../x')).toBeNull();
  });
});

const fixture = async (name: string) => {
  const m = await parseMime(new Uint8Array(readFileSync(new URL(`../fixtures/mime/routes/${name}`, import.meta.url))), { links: true });
  return { text: m.text, links: m.links };
};

describe('readRedditAlert (layouts unverified)', () => {
  it('F5Bot, plain text', async () => {
    expect(readRedditAlert(await fixture('f5bot.eml'))).toEqual({
      layout: 'f5bot', unread: 0, posts: [{ thread_id: 'abc123', subreddit: 'example', title: 'Where to get a cnc quote?', excerpt: null, keyword: 'cnc quote', comment: false }],
    });
  });
  it('F5Bot, HTML with its own redirects: posts and comments, not Hacker News', async () => {
    expect(readRedditAlert(await fixture('f5bot-html.eml'))).toEqual({
      layout: 'f5bot', unread: 0,
      posts: [
        { thread_id: 'abc123', subreddit: 'example', title: 'Need a machine shop in Europe for 50 aluminium parts', excerpt: 'Which tolerance should the drawing ask for?', keyword: 'machine shop', comment: false },
        { thread_id: 'def456', subreddit: 'other_sub', title: 'Best bead blast before anodizing', excerpt: 'The machine shop said it depends.', keyword: 'machine shop', comment: true },
      ],
    });
  });
  it('a service with linked titles; the "View" button is no title', () => {
    const r = readRedditAlert({
      text: 'New mention\nHow to bend 5 mm steel?\nIt cracks at the corner.\nView on Reddit',
      links: [{ href: `https://t.example.com/?url=${enc(THREAD)}`, text: 'View on Reddit' }, { href: THREAD, text: 'How to bend 5 mm steel?' }],
    });
    expect(r).toMatchObject({ layout: 'linked_title', unread: 0, posts: [{ thread_id: 'abc123', title: 'How to bend 5 mm steel?', excerpt: 'It cracks at the corner.' }] });
  });
  it('title and address on lines of their own; the title is not part of the entry above', () => {
    const r = readRedditAlert({ text: `First question here\n${THREAD}\nsome text\n\nSecond question here\n${THREAD.replace('abc123', 'def456')}`, links: [] });
    expect(r?.posts.map((p) => [p.thread_id, p.title, p.excerpt])).toEqual([['abc123', 'First question here', 'some text'], ['def456', 'Second question here', null]]);
    expect(r?.layout).toBe('title_and_address');
  });
  it('nothing recognised: null, so that a person looks at the mail', () => {
    for (const text of ['', 'Please confirm your address', 'Reddit Posts (/r/example/): Title\nhttps://click.example.com/opaque']) expect(readRedditAlert({ text, links: [] })).toBeNull();
    expect(redditAlert.parse({ id: 'x', from_email: 'a@example.com', subject: null, text: 'hello', links: [] })).toBeNull();
  });
  it('an entry without a usable address and entries above the limit are counted', () => {
    const many = Array.from({ length: MAX_POSTS + 3 }, (_, i) => THREAD.replace('abc123', `aaa${100 + i}`)).join('\n');
    const r = readRedditAlert({ text: `${many}\n\nReddit Posts (/r/example/): Lost\n`, links: [] });
    // None of the kept posts has a title either.
    expect([r?.posts.length, r?.unread]).toEqual([MAX_POSTS, MAX_POSTS + 4]);
  });
  it('hostile text is cut and cleaned, and long input ends quickly', () => {
    const r = readRedditAlert({ text: `Reddit Posts (/r/example/): Title \u202Eevil\u0000 https://evil.example/x ${'y'.repeat(900)}\n${THREAD}`, links: [] });
    expect(r?.posts[0].title).toMatch(/^Title evil y+$/);
    expect(r?.posts[0].title?.length).toBeLessThanOrEqual(300);
    const t = Date.now();
    for (const s of ['Reddit Posts (', ' * - ', 'https://', '%2F', '""', '\n']) readRedditAlert({ text: s.repeat(200_000), links: [] });
    expect(Date.now() - t).toBeLessThan(3_000);
  });
  it.each([
    ['spaces after "Keyword:"', `Keyword:${' '.repeat(150_000)}${'x'.repeat(100)}`],
    ['line separators', `Reddit Posts (/r/example/)${'\u2028'.repeat(150_000)}x`],
    ['punctuation behind an address', `https://a.b/${'!'.repeat(150_000)}x`],
    ['the same in many lines', `https://a.b/${'!'.repeat(3_900)}x\n`.repeat(50)],
  ])('one long line ends quickly: %s', async (_n, body) => {
    const m = await parseMime(new TextEncoder().encode(`From: admin@f5bot.com\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`), { links: true });
    const t = Date.now();
    readRedditAlert(m);
    expect(Date.now() - t).toBeLessThan(1_000);
  });
  it('a line above the limit is cut between words, and an address behind the cut is counted', () => {
    const r = readRedditAlert({ text: `Title of it\n${THREAD}\n${'word '.repeat(1_000)}${THREAD.replace('abc123', 'def456')}`, links: [] });
    expect([r?.posts.map((p) => p.thread_id), r?.unread]).toEqual([['abc123'], 1]);
  });
  const T2 = THREAD.replace('abc123', 'bbb222');
  const html = async (body: string) => readRedditAlert(await parseMime(new TextEncoder().encode(`From: a@example.com\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${body}`), { links: true }));
  const brief = (r: ReturnType<typeof readRedditAlert>) => r?.posts.map((p) => [p.thread_id, p.title, p.excerpt]);
  it.each(['View post', 'Discussion'])('entries that share the button text "%s" keep their own text', async (label) => {
    const entry = (title: string, text: string, href: string) => `<p>${title}</p><p>${text}</p><p><a href="${href}">${label}</a></p>`;
    const r = await html(entry('Looking for a new bike', 'Which one is nice?', THREAD) + entry('Need a CNC machine shop in Europe', '50 parts aluminium', T2) + '<p>Manage your alerts</p>');
    expect(brief(r)).toEqual([['abc123', 'Looking for a new bike', 'Which one is nice?'], ['bbb222', 'Need a CNC machine shop in Europe', '50 parts aluminium']]);
    // Whether a text stands above or below its button cannot be known: a person looks at the mail.
    expect(r?.unread).toBe(1);
  });
  it('a button of another service in between does not shift the threads', async () => {
    const r = await html(`<p>First question here</p><a href="${THREAD}">View post</a><p>Elsewhere</p><a href="https://news.example.com/1">View post</a><p>Second question here</p><a href="${T2}">View post</a>`);
    expect([brief(r), r?.unread]).toEqual([[['abc123', 'First question here', null], ['bbb222', 'Second question here', null]], 0]);
  });
  it('fewer lines than links with that text: no thread is guessed, and the posts count as unread', () => {
    const r = readRedditAlert({ text: 'First question here\nView post\nSecond question here\nView post | Share', links: [{ href: THREAD, text: 'View post' }, { href: T2, text: 'View post' }] });
    expect([brief(r), r?.unread]).toEqual([[['abc123', null, null], ['bbb222', null, null]], 2]);
  });
  it('linked titles with one button each keep their text; the same title in two subreddits stays two posts', async () => {
    const entry = (title: string, text: string, href: string) => `<p><a href="${href}">${title}</a></p><p>${text}</p><p><a href="${href}">View post</a></p>`;
    const r = await html(entry('How to bend 5 mm steel?', 'It cracks.', THREAD) + entry('How to bend 5 mm steel?', 'Posted here too.', T2));
    expect([brief(r), r?.unread]).toEqual([[['abc123', 'How to bend 5 mm steel?', 'It cracks.'], ['bbb222', 'How to bend 5 mm steel?', 'Posted here too.']], 0]);
  });
  it('text between two addresses that may belong to either is given to neither', () => {
    const r = readRedditAlert({ text: `Looking for a bike\nWhich one?\n${THREAD}\nNeed a machine shop\n50 parts\n${T2}`, links: [] });
    expect([brief(r), r?.unread]).toEqual([[['abc123', 'Which one?', null], ['bbb222', '50 parts', null]], 2]);
  });
  it('a comment is marked by its link; the text of the post wins over it', () => {
    const comment = `${THREAD}k9z8y7x/`;
    expect(threadOf(comment)?.comment).toBe(true);
    expect(threadOf(`${THREAD}?context=3`)?.comment).toBe(false);
    const c = `Reddit Comments (/r/example/): A title here\n${comment}\nfrom a comment`;
    const p = `Reddit Posts (/r/example/): A title here\n${THREAD}\nfrom the post`;
    expect(readRedditAlert({ text: c, links: [] })?.posts).toMatchObject([{ comment: true, excerpt: 'from a comment' }]);
    for (const text of [`${c}\n${p}`, `${p}\n${c}`]) expect(readRedditAlert({ text, links: [] })?.posts).toMatchObject([{ comment: false, excerpt: 'from the post' }]);
  });
});

it('alertMailOn: flag, value and mode', () => {
  const f = (enabled: boolean, mode: string, alert_mail: unknown) => alertMailOn({ enabled, mode, value: { alert_mail } });
  expect([f(true, 'assist', true), f(true, 'auto', true), f(false, 'assist', true), f(true, 'shadow', true), f(true, 'assist', 'true'), f(true, 'assist', undefined)]).toEqual([true, true, false, false, false, false]);
});

describe('storeRedditLeads on the migrated schema', () => {
  let sqlite: SqliteD1;
  let db: ReturnType<typeof dbFromEnv>;
  const post = (o: Partial<AlertPost> = {}): AlertPost => ({ thread_id: 'abc123', subreddit: 'example', title: 'Need a machine shop in Europe', excerpt: 'Any idea?', keyword: 'shop', comment: false, ...o });
  const collected = redditLeadRow({ id: 'abc123', title: 'Need a machine shop in Europe', selftext: 'full text', author: 'someone', permalink: '/r/example/comments/abc123/need_a/', score: 1, num_comments: 0, created_utc: 1_790_000_000, subreddit: 'example' }, matchKeywords('', [], 'reddit'));
  beforeEach(async () => {
    sqlite = createSqliteDriver();
    db = dbFromEnv(opsEnv({ ...agentBindings(), DB: sqlite.d1, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) } as never));
    sqlite.exec('DELETE FROM lead_keywords');
    await db.insert('lead_keywords', [{ keyword: 'need a machine shop', category: 'sourcing_intent', weight: 3 }, { keyword: 'europe', category: 'geographic_europe', weight: 2 }]);
  });
  afterEach(() => sqlite.close());

  it('one scored row per thread; a second run adds nothing; no match of ours is low', async () => {
    const posts = [post(), post({ thread_id: 'def456', title: null, excerpt: null, subreddit: null })];
    expect(await storeRedditLeads(db, posts)).toEqual({ created: 2, known: 0 });
    expect(await storeRedditLeads(db, posts)).toEqual({ created: 0, known: 2 });
    const rows = await db.select<Record<string, unknown>>('leads', { order: [{ column: 'external_id', ascending: true }] });
    expect(rows).toMatchObject([
      { source: 'reddit', external_id: 'abc123', source_url: 'https://www.reddit.com/comments/abc123/', subreddit: 'r/example', auto_score: 'high', lead_score: 'high', status: 'new', author: null, body: 'Any idea?' },
      { external_id: 'def456', auto_score: 'low', matched_keywords: ['shop'], subreddit: null },
    ]);
  });
  it('the row says that its text is a comment; the note is not scored', async () => {
    await storeRedditLeads(db, [post({ comment: true })]);
    expect(await db.select('leads', {})).toMatchObject([{ body: `${COMMENT_NOTE}\nAny idea?`, auto_score: 'high' }]);
  });
  it('a thread the collector stored under another address is known', async () => {
    await db.insert('leads', { ...collected, lead_score: 'low', auto_score: 'low' });
    expect(await storeRedditLeads(db, [post()])).toEqual({ created: 0, known: 1 });
    expect(await db.select('leads', {})).toHaveLength(1);
  });
  it('the other way round: the collector meets a unique violation, which it takes as known', async () => {
    await storeRedditLeads(db, [post()]);
    await expect(db.insert('leads', { ...collected, lead_score: 'low', auto_score: 'low' }, { onConflict: ['source_url'], ignoreDuplicates: true, returning: 'id' })).rejects.toMatchObject({ code: '23505' });
  });
  it('apply checks the stored posts again', async () => {
    expect(await redditAlert.apply!(db as never, { posts: [{ thread_id: '../x', title: 'a' }, null, { thread_id: 'abc123', subreddit: 'a b', title: 'Fine' }] })).toEqual({ created: 1, known: 0 });
    expect(await db.select('leads', {})).toMatchObject([{ subreddit: null, title: 'Fine' }]);
    expect(await redditAlert.apply!(db as never, {})).toEqual({ created: 0, known: 0 });
  });
  it('the seed: alert_mail off, the collector as before', () => {
    expect(JSON.parse(String(sqlite.rows(`SELECT value FROM feature_flags WHERE "key" = 'agent.growth.reddit'`)[0].value))).toEqual({ mode: 'assist', alert_mail: false, collector: true });
  });
});
