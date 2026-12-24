// WP7-8a: post-to-social-media (PHASE7_SPEC.md §4.11 row 18) with a staff session: the English article of the group
// is posted to Facebook and LinkedIn with the live text, link and Gemini hashtags (AI Gateway chain), the article is
// marked, the answer is {success, posted_to, results, errors, english_article_used, post_content_preview}; a missing
// secret puts that platform in errors without a request; the hashtag call is recorded on one priced run; a Gemini
// failure uses the default hashtags; validation.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSocialFunction, DEFAULT_HASHTAGS, formatPostContent, parseHashtags, socialExcerpt } from '../../../src/data-plane/functions/social';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { failText, makeTestP5Ports, okText, P5MemoryDb, type TestP5Ports } from '../../../src/ports/p5-stub/index';
import { FakeKV } from '../../helpers/agent-env';
import { opsEnv } from '../../helpers/ops';
import { answer, fnContext, fnRequest } from './harness-8a';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const NOW = Date.UTC(2026, 11, 6, 10, 0, 0);
const EN = 'e0000000-0000-4000-8000-000000000001';
const DE = 'e0000000-0000-4000-8000-000000000002';
const DRAFT = 'e0000000-0000-4000-8000-000000000003';
const GROUP = 'e0000000-0000-4000-8000-0000000000aa';
/** Synthetic provider values, built at run time. */
const FB_TOKEN = ['fb', 'test', 'value'].join('-');
const LI_TOKEN = ['li', 'test', 'value'].join('-');

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: any;
}

function harness(o: { flag?: Record<string, unknown>; secrets?: boolean; facebook?: (req: Sent) => Response; linkedin?: (req: Sent) => Response } = {}) {
  const db = new P5MemoryDb({ clock: () => new Date(NOW) });
  db.seed('articles', [
    { id: EN, title: 'Anodising Guide', slug: 'anodising-guide', content: '<p>Body text.</p>', excerpt: 'A practical anodising guide.', language: 'en', status: 'published', translation_id: GROUP, featured_image: 'https://img.example/en.png' },
    { id: DE, title: 'Eloxieren', slug: 'eloxieren', content: '<p>Text.</p>', excerpt: 'Ein Leitfaden.', language: 'de', status: 'published', translation_id: GROUP, featured_image: null },
    { id: DRAFT, title: 'Draft', slug: 'draft', content: 'x', language: 'en', status: 'draft', translation_id: null },
  ]);
  const p5: TestP5Ports = makeTestP5Ports();
  p5.textLlm.setScript(() => okText('cnc\n#machining\n\nAnodising\n'));
  const sent: Sent[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => {
      headers[k] = v;
    });
    const s: Sent = { url: req.url, headers, body: JSON.parse(await req.text()) };
    sent.push(s);
    if (req.url.startsWith('https://graph.facebook.com/')) return (o.facebook ?? (() => Response.json({ id: 'fb_post_1' })))(s);
    if (req.url === 'https://api.linkedin.com/rest/posts') return (o.linkedin ?? (() => new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:1' } })))(s);
    return new Response('unexpected', { status: 599 });
  }) as typeof fetch;
  const secrets: Partial<DataPlaneEnv> = o.secrets === false ? {} : { FACEBOOK_PAGE_ID: '1234', FACEBOOK_ACCESS_TOKEN: FB_TOKEN, LINKEDIN_ORG_ID: '5678', LINKEDIN_ACCESS_TOKEN: LI_TOKEN };
  const flags = new FakeKV();
  if (o.flag) flags.setJson('agent.content_daily', o.flag);
  const env = opsEnv({ ...secrets, FLAGS: flags as unknown as KVNamespace } as Partial<DataPlaneEnv>) as DataPlaneEnv;
  const handler = createSocialFunction({ db: () => db, p5: () => p5, fetch: fetchImpl, sleep: async () => {} });
  const call = async (json: unknown) => {
    const { status, body } = await answer(await handler(fnRequest('post-to-social-media', { method: 'POST', json }), '', fnContext({ who: 'staff', env, now: () => new Date(NOW) })));
    return { status, body: body as any };
  };
  return { db, p5, sent, call };
}

describe('post-to-social-media', () => {
  it('posts the English article of the group to both platforms and marks the article', async () => {
    const h = harness();
    const a = await h.call({ article_id: DE });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({
      success: true,
      posted_to: ['Facebook', 'LinkedIn'],
      errors: [],
      english_article_used: EN,
      results: { facebook: { success: true, postId: 'fb_post_1' }, linkedin: { success: true, postId: 'urn:li:share:1' } },
    });
    const post = formatPostContent('A practical anodising guide.', 'https://www.micronshub.eu/en/blog/anodising-guide', ['cnc', 'machining', 'Anodising']);
    expect(post).toBe('A practical anodising guide.\n\nRead the full article: https://www.micronshub.eu/en/blog/anodising-guide\n\n#cnc #machining #Anodising');
    expect(a.body.post_content_preview).toBe(post.substring(0, 200) + '...');
    const [fb, li] = h.sent;
    expect(fb.url).toBe('https://graph.facebook.com/v21.0/1234/feed');
    expect(fb.body).toEqual({ message: post, link: 'https://www.micronshub.eu/en/blog/anodising-guide', access_token: FB_TOKEN });
    expect(li.headers.authorization).toBe(`Bearer ${LI_TOKEN}`);
    expect(li.headers['linkedin-version']).toBe('202401');
    expect(li.body).toMatchObject({ author: 'urn:li:organization:5678', commentary: post, content: { article: { source: 'https://www.micronshub.eu/en/blog/anodising-guide', title: 'Anodising Guide', thumbnail: 'https://img.example/en.png' } } });
    const de = h.db.rows('articles').find((r) => r.id === DE)!;
    expect(de).toMatchObject({ posted_to_facebook: true, facebook_post_id: 'fb_post_1', posted_to_linkedin: true, linkedin_post_id: 'urn:li:share:1', social_posted_at: new Date(NOW).toISOString() });
    expect(JSON.stringify(a.body)).not.toContain(FB_TOKEN);
  });

  it('the hashtag call is recorded on one content_daily run that carries its usage and cost', async () => {
    const h = harness();
    h.p5.textLlm.setScript((call) => okText('cnc\nmachining', { model: call.model, usage: { input_tokens: 300, output_tokens: 20, cost_usd: 0.0004 } }));
    const a = await h.call({ article_id: DE });
    expect(a.status).toBe(200);
    const runs = h.db.rows('agent_runs');
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ agent: 'content_daily', trigger: 'dashboard', status: 'succeeded', subject_type: 'article', subject_id: DE, llm_calls: 1, input_tokens: 300, output_tokens: 20 });
    expect(Number(runs[0].cost_cents)).toBeGreaterThan(0);
    expect(String(runs[0].idempotency_key)).toMatch(/^content_daily:social:/);
    expect(runs[0].output).toMatchObject({ step: 'social-hashtags', hashtags: 2 });
    expect(h.p5.textLlm.calls).toHaveLength(1);
    expect(h.p5.textLlm.calls[0].meta).toMatchObject({ agent: 'content_daily', run_id: runs[0].id, step: 'social-hashtags', prompt: 'content.social_hashtags@v1' });
  });

  it('monthly AI cost cap reached: posts with the default hashtags, no model call', async () => {
    const h = harness({ flag: { enabled: true, value: { mode: 'assist', max_cost_cents_per_month: 0 } } });
    const a = await h.call({ article_id: DE });
    expect(a.status).toBe(200);
    expect(h.p5.textLlm.calls).toEqual([]);
    expect(h.sent[0].body.message).toMatch(/#\w+/);
    expect(h.db.rows('agent_runs', ['agent', 'eq', 'content_daily'])).toMatchObject([{ status: 'skipped', error: 'monthly_cap', llm_calls: 0 }]);
  });

  it('custom_text replaces the excerpt; platforms limits the targets', async () => {
    const h = harness();
    const a = await h.call({ article_id: EN, platforms: ['linkedin'], custom_text: 'Our new guide is out.' });
    expect(a.body).toMatchObject({ success: true, posted_to: ['LinkedIn'] });
    expect(a.body.results.facebook).toBeUndefined();
    expect(a.body.english_article_used).toBeUndefined();
    expect(h.sent.map((s) => s.url)).toEqual(['https://api.linkedin.com/rest/posts']);
    expect(h.sent[0].body.commentary.startsWith('Our new guide is out.\n\nRead the full article: ')).toBe(true);
  });

  it('missing secrets: each platform in errors without a request -> 502 with the joined errors', async () => {
    const h = harness({ secrets: false });
    const a = await h.call({ article_id: EN });
    expect(a.status).toBe(502);
    expect(a.body).toMatchObject({
      success: false,
      posted_to: [],
      errors: ['Facebook: Facebook credentials not configured', 'LinkedIn: LinkedIn credentials not configured'],
      error: 'Facebook: Facebook credentials not configured; LinkedIn: LinkedIn credentials not configured',
    });
    expect(h.sent).toEqual([]);
    expect(h.db.rows('articles').find((r) => r.id === EN)!.social_posted_at ?? null).toBeNull();
  });

  it('a provider error is reported for that platform; the other one still posts', async () => {
    const h = harness({ facebook: () => Response.json({ error: { message: 'Invalid OAuth access token.' } }, { status: 400 }) });
    const a = await h.call({ article_id: EN });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ posted_to: ['LinkedIn'], errors: ['Facebook: Invalid OAuth access token.'] });
    const en = h.db.rows('articles').find((r) => r.id === EN)!;
    expect(en.posted_to_linkedin).toBe(true);
    expect(en.posted_to_facebook ?? false).toBe(false);
  });

  it('a Gemini failure falls back to the default hashtags; the run is closed failed with the billed usage', async () => {
    const h = harness();
    h.p5.textLlm.setScript((call) => failText('other', { status: 400, usage: { input_tokens: 50, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_usd: 0.0001, model: call.model } }));
    await h.call({ article_id: EN, platforms: ['facebook'] });
    expect(h.sent[0].body.message.endsWith(`\n\n${DEFAULT_HASHTAGS.map((t) => `#${t}`).join(' ')}`)).toBe(true);
    const runs = h.db.rows('agent_runs');
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ agent: 'content_daily', status: 'failed', error: 'social-hashtags: GeminiCallError', llm_calls: 1, input_tokens: 50 });
  });

  it('validation: article_id required, unknown article 404, unpublished article 400', async () => {
    const h = harness();
    expect(await h.call({})).toEqual({ status: 400, body: { error: 'article_id is required' } });
    expect(await h.call({ article_id: 'e0000000-0000-4000-8000-000000000009' })).toEqual({ status: 404, body: { error: 'Article not found' } });
    expect(await h.call({ article_id: DRAFT })).toEqual({ status: 400, body: { error: 'Article must be published before posting to social media' } });
    expect(h.sent).toEqual([]);
    expect(h.p5.textLlm.calls).toEqual([]);
    expect(h.db.rows('agent_runs')).toEqual([]);
  });

  it('excerpt and hashtag helpers follow the live rules', () => {
    expect(socialExcerpt({ title: 'T', content: null, excerpt: ' ', meta_description: ' md ' })).toBe('md');
    const long = `<p>${'Word. '.repeat(80)}</p>`;
    expect(socialExcerpt({ title: 'T', content: long, excerpt: null, meta_description: null }).endsWith('...')).toBe(true);
    expect(socialExcerpt({ title: 'T', content: null, excerpt: null, meta_description: null })).toBe('T');
    expect(parseHashtags('#a\n b \n\n#c\n' + 'x\n'.repeat(20))).toHaveLength(10);
    expect(formatPostContent('x'.repeat(4000), 'https://u', ['t']).length).toBeLessThanOrEqual(3000);
  });
});
