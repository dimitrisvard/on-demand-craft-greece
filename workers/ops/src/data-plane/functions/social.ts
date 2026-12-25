// post-to-social-media (PHASE7_SPEC.md §4.11 row 18): posts an article to the Facebook Page and the LinkedIn
// organisation with the request and answer of the deployed function.
//
// Steps
//   1. body {article_id, platforms?, custom_text?}: no article_id -> 400 {error: "article_id is required"}; platforms
//      absent = both, else the listed ones ('facebook', 'linkedin')
//   2. the article: missing -> 404 {error: "Article not found"}; not published -> 400 {error: "Article must be published
//      before posting to social media"}; the English article of its translation group is the source of the post
//      (else the article itself)
//   3. text = custom_text, else excerpt, meta description, the first 300 characters of the content or the title;
//      5-10 hashtags from Gemini through the AI Gateway (content/gemini-chain.ts, 30 s per call), the live default
//      tags on any failure; post = text (cut to fit 3,000 characters) + "Read the full article: <url>" + hashtags,
//      url = ${SITE_ORIGIN}/en/blog/<English slug>
//   4. Facebook: POST graph.facebook.com/v21.0/<FACEBOOK_PAGE_ID>/feed {message, link, access_token}; LinkedIn: POST
//      api.linkedin.com/rest/posts (organisation author, article content). A platform without its two secrets is
//      answered "<Platform> credentials not configured" without a request
//   5. a platform that succeeded marks the article (social_posted_at, posted_to_*, *_post_id)
//   6. answer {success, posted_to, results, errors, english_article_used, post_content_preview}: 200 when a platform
//      succeeded, else 502 with error = the joined platform errors
//
// Rules
//   - Staff only: 401 {"error":"Authentication required"}, 403 {"error":"Staff access required"}.
//   - Tokens are sent to their provider only and never logged or answered; provider error texts are answered (as
//     live) but never logged. Log lines carry the platforms' outcomes only.
//   - The hashtag call is recorded on a run, as every model call of the content functions: agent content_daily,
//     trigger dashboard, idempotency key 'content_daily:social:<uuid>', subject article/<article_id>; the gateway
//     metadata carries that run id (step social-hashtags). The run is closed with the call's usage and cost:
//     'succeeded' with the hashtag count, or 'failed' with a code (the post then uses the default tags). When the
//     run cannot be opened, no model call is made and the default tags are used.

import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { readFlag } from '../../agents/flags';
import { MONTHLY_CAP, monthlyCapReached } from '../../agents/monthly-cap';
import { addUsage, closeRun, EMPTY_USAGE, openRun, type UsageAcc } from '../../agents/runs';
import { isStudy } from '../../case-studies/articles';
import { callGemini, geminiFailureUsage, isGeminiOverloaded } from '../../content/gemini-chain';
import { CONTENT_FLAG, tenantOf } from '../../content/flag';
import type { Db } from '../../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../../env';
import { makeP5Ports, type P5Ports } from '../../ports/p5';
import { callDb, errorName, readJsonObject, roleGate, UUID_PATTERN, type RoleGateBodies } from './auth-gate';
import type { FnContext, FnHandler } from './registry';

export const CONTENT_BODIES: RoleGateBodies = Object.freeze({ unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } });

/** Hashtags when Gemini gives none (the deployed defaults). */
export const DEFAULT_HASHTAGS: readonly string[] = Object.freeze(['Manufacturing', 'CNCMachining', 'Engineering', 'Greece', 'IndustrialDesign']);
export const HASHTAG_TIMEOUT_MS = 30_000;
export const PROVIDER_TIMEOUT_MS = 30_000;
export const FACEBOOK_GRAPH_BASE = 'https://graph.facebook.com/v21.0';
export const LINKEDIN_POSTS_URL = 'https://api.linkedin.com/rest/posts';
export const SOCIAL_HASHTAGS_PROMPT_ID = 'content.social_hashtags@v1';
/** Agent and usage step of the hashtag call's run. */
export const SOCIAL_RUN_AGENT = 'content_daily' as const;
export const SOCIAL_HASHTAGS_STEP = 'social-hashtags';

export interface SocialFnDeps {
  db?: (fc: FnContext) => Db;
  p5?: (env: OpsEnv) => P5Ports;
  /** fetch of the provider calls (default: the global fetch). */
  fetch?: typeof fetch;
  /** Waits between same-model Gemini attempts (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
}

interface ArticleRow {
  id: string;
  title: string;
  slug: string;
  content: string | null;
  excerpt: string | null;
  meta_description: string | null;
  language: string;
  status: string;
  translation_id: string | null;
  featured_image: string | null;
}

export interface PlatformResult {
  success: boolean;
  postId?: string;
  error?: string;
}

const ARTICLE_COLUMNS = 'id,title,slug,content,excerpt,meta_description,language,status,translation_id,featured_image';

/** Tags removed, whitespace collapsed. */
export function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

/** The live social excerpt: excerpt > meta description > the first ~300 characters of the content > title. */
export function socialExcerpt(article: Pick<ArticleRow, 'title' | 'content' | 'excerpt' | 'meta_description'>): string {
  if (article.excerpt && article.excerpt.trim()) return article.excerpt.trim();
  if (article.meta_description && article.meta_description.trim()) return article.meta_description.trim();
  if (article.content) {
    const plainText = stripHtml(article.content);
    if (plainText.length > 300) {
      const truncated = plainText.substring(0, 300);
      const lastSentence = truncated.lastIndexOf('.');
      const lastSpace = truncated.lastIndexOf(' ');
      const cutAt = lastSentence > 200 ? lastSentence + 1 : lastSpace > 0 ? lastSpace : 300;
      return truncated.substring(0, cutAt) + '...';
    }
    return plainText;
  }
  return article.title;
}

/** The live hashtag prompt. */
export function hashtagPrompt(title: string, excerpt: string, content: string): string {
  const textContent = stripHtml(content).substring(0, 2000);
  return `Analyze this blog article and generate 5-10 relevant hashtags for social media posting.

Title: ${title}
Excerpt: ${excerpt}
Content: ${textContent}

Generate hashtags that are:
- Relevant to manufacturing/CNC/engineering topics
- Industry-standard terms
- Appropriate for both Facebook and LinkedIn
- Mix of broad and specific tags

    Return only the hashtags, one per line, without # prefix.`;
}

/** Hashtags of a model answer: one per line, '#' removed, at most 10. */
export function parseHashtags(text: string): string[] {
  return text
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => (line.startsWith('#') ? line.substring(1) : line))
    .slice(0, 10);
}

/** The live post text: text (cut to the 3,000-character limit), the article link and the hashtags. */
export function formatPostContent(text: string, articleUrl: string, hashtags: readonly string[]): string {
  const hashtagsText = hashtags.map((tag) => `#${tag}`).join(' ');
  const urlPart = `\n\nRead the full article: ${articleUrl}`;
  const hashPart = `\n\n${hashtagsText}`;
  const maxTextLen = 3000 - urlPart.length - hashPart.length;
  const trimmedText = text.length > maxTextLen ? text.substring(0, maxTextLen - 3) + '...' : text;
  return `${trimmedText}${urlPart}${hashPart}`;
}

async function postToFacebook(fetchImpl: typeof fetch, pageId: string, accessToken: string, message: string, link: string): Promise<PlatformResult> {
  try {
    const response = await fetchImpl(`${FACEBOOK_GRAPH_BASE}/${encodeURIComponent(pageId)}/feed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, link, access_token: accessToken }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    const data = (await response.json().catch(() => ({}))) as { id?: unknown; error?: { message?: unknown } };
    if (!response.ok) {
      const message = typeof data.error?.message === 'string' ? data.error.message : `Facebook API error: ${response.status}`;
      return { success: false, error: message };
    }
    return typeof data.id === 'string' ? { success: true, postId: data.id } : { success: true };
  } catch (e) {
    return { success: false, error: errorName(e) === 'TimeoutError' ? 'Facebook API timeout' : 'Facebook API unreachable' };
  }
}

async function postToLinkedIn(
  fetchImpl: typeof fetch,
  orgId: string,
  accessToken: string,
  text: string,
  articleUrl: string,
  articleTitle: string,
  imageUrl: string | undefined,
): Promise<PlatformResult> {
  try {
    const response = await fetchImpl(LINKEDIN_POSTS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'X-Restli-Protocol-Version': '2.0.0',
        'LinkedIn-Version': '202401',
      },
      body: JSON.stringify({
        author: `urn:li:organization:${orgId}`,
        commentary: text,
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        content: { article: { source: articleUrl, title: articleTitle || '', description: text.substring(0, 200), ...(imageUrl ? { thumbnail: imageUrl } : {}) } },
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (response.status === 201 || response.status === 200) {
      await response.body?.cancel().catch(() => {});
      const postUrn = response.headers.get('x-restli-id') || response.headers.get('x-linkedin-id');
      return postUrn ? { success: true, postId: postUrn } : { success: true };
    }
    const data = (await response.json().catch(() => ({}))) as { message?: unknown; error?: { message?: unknown } };
    const message = typeof data.message === 'string' ? data.message : typeof data.error?.message === 'string' ? data.error.message : `LinkedIn API error: ${response.status}`;
    return { success: false, error: message };
  } catch (e) {
    return { success: false, error: errorName(e) === 'TimeoutError' ? 'LinkedIn API timeout' : 'LinkedIn API unreachable' };
  }
}

/**
 * 5-10 hashtags from Gemini, the call recorded on its own run (see the header); the default tags on any failure.
 * Never throws: a run that cannot be opened or closed is logged with the error class only.
 */
/** True when the articles' monthly AI cost cap is reached (flag agent.content_daily, no cap by default): the dashboard
 *  buttons then make no model call either. */
export async function contentCapReached(fc: FnContext, db: Db, p5: P5Ports): Promise<boolean> {
  const telegram = {
    async sendText(text: string): Promise<void> {
      const r = await p5.telegramText.send(text);
      if (!r.ok) throw new Error(r.status === null ? 'telegram: network error' : `telegram sendMessage: ${r.status}`);
    },
  };
  return monthlyCapReached(fc.env, { db, clock: { now: () => fc.now() }, telegram }, CONTENT_FLAG, await readFlag(fc.env, CONTENT_FLAG));
}

/** Error text of a dashboard button the cap stopped. */
export const CAP_REACHED_MESSAGE = 'The monthly AI cost cap for articles is reached. Raise it under Approvals, Agent switches, or wait until next month.';

async function hashtagsOnRun(
  db: Db,
  p5: P5Ports,
  fc: FnContext,
  article: { id: string },
  prompt: string,
  sleep: SocialFnDeps['sleep'],
): Promise<string[]> {
  const tenant = tenantOf(fc.env);
  let runId: string;
  try {
    const run = await openRun(db, {
      agent: SOCIAL_RUN_AGENT,
      trigger: 'dashboard',
      idempotency_key: `${SOCIAL_RUN_AGENT}:social:${fc.uuid()}`,
      subject_type: 'article',
      subject_id: article.id,
      tenant_id: tenant,
    });
    runId = run.run_id;
  } catch (e) {
    console.error(formatLogLine(LOG_PREFIX, 'data functions social run not opened', { error: errorName(e) }));
    return [...DEFAULT_HASHTAGS];
  }
  let acc: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  let hashtags: string[] = [...DEFAULT_HASHTAGS];
  let outcome: Parameters<typeof closeRun>[2];
  try {
    if (await contentCapReached(fc, db, p5)) {
      await closeRun(db, runId, { status: 'skipped', error: MONTHLY_CAP, output: { step: SOCIAL_HASHTAGS_STEP, reason: MONTHLY_CAP, defaults_used: true } }, acc);
      return hashtags;
    }
    const answer = await callGemini(p5.textLlm, prompt, {
      meta: { agent: SOCIAL_RUN_AGENT, run_id: runId, tenant_id: tenant, step: SOCIAL_HASHTAGS_STEP, prompt: SOCIAL_HASHTAGS_PROMPT_ID },
      timeoutMs: HASHTAG_TIMEOUT_MS,
      sleep,
    });
    for (const u of answer.usage) acc = addUsage(acc, u, SOCIAL_HASHTAGS_STEP);
    const parsed = parseHashtags(answer.text);
    if (parsed.length > 0) hashtags = parsed;
    outcome = { status: 'succeeded', output: { step: SOCIAL_HASHTAGS_STEP, hashtags: parsed.length, defaults_used: parsed.length === 0 } };
  } catch (e) {
    for (const u of geminiFailureUsage(e)) acc = addUsage(acc, u, SOCIAL_HASHTAGS_STEP);
    console.error(formatLogLine(LOG_PREFIX, 'data functions social hashtags default', { error: errorName(e) }));
    outcome = { status: 'failed', error: isGeminiOverloaded(e) ? 'gemini_overloaded' : `${SOCIAL_HASHTAGS_STEP}: ${errorName(e)}`, output: { step: SOCIAL_HASHTAGS_STEP, defaults_used: true } };
  }
  try {
    await closeRun(db, runId, outcome, acc);
  } catch (e) {
    console.error(formatLogLine(LOG_PREFIX, 'data functions run close failed', { run_id: runId, error: errorName(e) }));
  }
  return hashtags;
}

export function createSocialFunction(deps: SocialFnDeps = {}): FnHandler {
  const dbOf = deps.db ?? callDb;
  const p5Of = deps.p5 ?? ((env: OpsEnv) => makeP5Ports(env));
  const fetchOf = (): typeof fetch => deps.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

  return async (request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', CONTENT_BODIES);
    if (denied) return denied;
    const body = await readJsonObject(request);
    if (!body.ok) return jsonResponse(400, { error: 'Invalid JSON body' });
    const { article_id, platforms, custom_text } = body.value;
    if (!article_id) return jsonResponse(400, { error: 'article_id is required' });
    if (typeof article_id !== 'string' || !UUID_PATTERN.test(article_id)) return jsonResponse(404, { error: 'Article not found' });
    const wanted = Array.isArray(platforms) ? platforms.filter((p): p is string => typeof p === 'string') : null;
    const postToFb = wanted ? wanted.includes('facebook') : true;
    const postToLi = wanted ? wanted.includes('linkedin') : true;

    const db = dbOf(fc);
    const env = fc.env;
    const found = await db.select<ArticleRow & Record<string, unknown>>('articles', { columns: ARTICLE_COLUMNS, filters: [['id', 'eq', article_id]], limit: 1 });
    const article = found[0];
    if (!article) return jsonResponse(404, { error: 'Article not found' });
    if (article.status !== 'published') return jsonResponse(400, { error: 'Article must be published before posting to social media' });
    if (await isStudy(db, article.translation_id)) return jsonResponse(409, { error: 'This is a case study: the customer agreed to the page on our website, not to posts on social media.', code: 'case_study' });

    let english: ArticleRow = article;
    if (article.language !== 'en' && article.translation_id) {
      const rows = await db.select<ArticleRow & Record<string, unknown>>('articles', {
        columns: ARTICLE_COLUMNS,
        filters: [['translation_id', 'eq', article.translation_id], ['language', 'eq', 'en']],
        limit: 2,
      });
      if (rows.length === 1) english = rows[0];
    }

    const siteUrl = env.SITE_ORIGIN.replace(/\/+$/, '');
    const articleUrl = `${siteUrl}/en/blog/${english.slug}`;
    const excerpt = socialExcerpt(english);
    const hashtags = await hashtagsOnRun(db, p5Of(env), fc, article, hashtagPrompt(english.title, excerpt, english.content || ''), deps.sleep);
    const text = typeof custom_text === 'string' && custom_text ? custom_text : excerpt;
    const postContent = formatPostContent(text, articleUrl, hashtags);
    const featuredImage = english.featured_image || article.featured_image || undefined;

    const results: { facebook?: PlatformResult; linkedin?: PlatformResult } = {};
    if (postToFb) {
      results.facebook =
        env.FACEBOOK_PAGE_ID && env.FACEBOOK_ACCESS_TOKEN
          ? await postToFacebook(fetchOf(), env.FACEBOOK_PAGE_ID, env.FACEBOOK_ACCESS_TOKEN, postContent, articleUrl)
          : { success: false, error: 'Facebook credentials not configured' };
    }
    if (postToLi) {
      results.linkedin =
        env.LINKEDIN_ORG_ID && env.LINKEDIN_ACCESS_TOKEN
          ? await postToLinkedIn(fetchOf(), env.LINKEDIN_ORG_ID, env.LINKEDIN_ACCESS_TOKEN, postContent, articleUrl, english.title, featuredImage)
          : { success: false, error: 'LinkedIn credentials not configured' };
    }

    if (results.facebook?.success || results.linkedin?.success) {
      const update: Record<string, unknown> = { social_posted_at: fc.now().toISOString() };
      if (results.facebook?.success) {
        update.posted_to_facebook = true;
        update.facebook_post_id = results.facebook.postId ?? null;
      }
      if (results.linkedin?.success) {
        update.posted_to_linkedin = true;
        update.linkedin_post_id = results.linkedin.postId ?? null;
      }
      try {
        await db.update('articles', update, { filters: [['id', 'eq', article_id]] });
      } catch (e) {
        // The post is out; a failed mark is logged (as live) and the answer still reports the post.
        console.error(formatLogLine(LOG_PREFIX, 'data functions social mark failed', { error: errorName(e) }));
      }
    }

    const postedTo: string[] = [];
    if (results.facebook?.success) postedTo.push('Facebook');
    if (results.linkedin?.success) postedTo.push('LinkedIn');
    const errors: string[] = [];
    if (results.facebook?.error) errors.push(`Facebook: ${results.facebook.error}`);
    if (results.linkedin?.error) errors.push(`LinkedIn: ${results.linkedin.error}`);
    console.log(
      formatLogLine(LOG_PREFIX, 'data functions post-to-social-media', {
        facebook: results.facebook ? (results.facebook.success ? 'posted' : 'failed') : undefined,
        linkedin: results.linkedin ? (results.linkedin.success ? 'posted' : 'failed') : undefined,
      }),
    );
    const answer: Record<string, unknown> = {
      success: postedTo.length > 0,
      posted_to: postedTo,
      results,
      errors,
      english_article_used: english.id !== article.id ? english.id : undefined,
      post_content_preview: postContent.substring(0, 200) + '...',
    };
    if (postedTo.length === 0) answer.error = errors.join('; ') || 'Failed to post to any platform';
    return jsonResponse(postedTo.length > 0 ? 200 : 502, answer);
  };
}

/** /functions/v1/post-to-social-media (STAFF). */
export const postToSocialMedia: FnHandler = createSocialFunction();
