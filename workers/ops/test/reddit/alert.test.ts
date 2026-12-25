// Roadmap WP 6.5: keyword-alert mails. Links, layouts (all invented, see the header of reddit-alert.ts), the lead rows and
// the duplicate check against the collector's rows on the migrated schema.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { matchKeywords } from '../../src/collectors/keywords';
import { redditLeadRow } from '../../src/collectors/reddit';
import { alertMailOn, MAX_POSTS, readRedditAlert, redditAlert, storeRedditLeads, threadOf, threadUrl, type AlertPost } from '../../src/intake-routes/reddit-alert';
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
      layout: 'f5bot', unread: 0, posts: [{ thread_id: 'abc123', subreddit: 'example', title: 'Where to get a cnc quote?', excerpt: null, keyword: 'cnc quote' }],
    });
  });
  it('F5Bot, HTML with its own redirects: posts and comments, not Hacker News', async () => {
    expect(readRedditAlert(await fixture('f5bot-html.eml'))).toEqual({
      layout: 'f5bot', unread: 0,
      posts: [
        { thread_id: 'abc123', subreddit: 'example', title: 'Need a machine shop in Europe for 50 aluminium parts', excerpt: 'Which tolerance should the drawing ask for?', keyword: 'machine shop' },
        { thread_id: 'def456', subreddit: 'other_sub', title: 'Best bead blast before anodizing', excerpt: 'The machine shop said it depends.', keyword: 'machine shop' },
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
    expect([r?.posts.length, r?.unread]).toEqual([MAX_POSTS, 4]);
  });
  it('hostile text is cut and cleaned, and long input ends quickly', () => {
    const r = readRedditAlert({ text: `Reddit Posts (/r/example/): Title \u202Eevil\u0000 https://evil.example/x ${'y'.repeat(900)}\n${THREAD}`, links: [] });
    expect(r?.posts[0].title).toMatch(/^Title evil y+$/);
    expect(r?.posts[0].title?.length).toBeLessThanOrEqual(300);
    const t = Date.now();
    for (const s of ['Reddit Posts (', ' * - ', 'https://', '%2F', '""', '\n']) readRedditAlert({ text: s.repeat(200_000), links: [] });
    expect(Date.now() - t).toBeLessThan(3_000);
  });
});

it('alertMailOn: flag, value and mode', () => {
  const f = (enabled: boolean, mode: string, alert_mail: unknown) => alertMailOn({ enabled, mode, value: { alert_mail } });
  expect([f(true, 'assist', true), f(true, 'auto', true), f(false, 'assist', true), f(true, 'shadow', true), f(true, 'assist', 'true'), f(true, 'assist', undefined)]).toEqual([true, true, false, false, false, false]);
});

describe('storeRedditLeads on the migrated schema', () => {
  let sqlite: SqliteD1;
  let db: ReturnType<typeof dbFromEnv>;
  const post = (o: Partial<AlertPost> = {}): AlertPost => ({ thread_id: 'abc123', subreddit: 'example', title: 'Need a machine shop in Europe', excerpt: 'Any idea?', keyword: 'shop', ...o });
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
