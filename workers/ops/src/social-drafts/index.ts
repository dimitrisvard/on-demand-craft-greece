// Drafts of social posts from published articles (roadmap WP 7.3, flag agent.social_drafts). runSocialDrafts() is the
// inline job 'social-drafts' of the schedule, once a day:
//
//   due today? -> cost cap -> article and format (pick.ts) -> one model call, checks (text.ts), at most one more call
//   -> social_stories -> cards: LinkedIn, Facebook (only when connected), video script, carousel
//
// Rules
//   - Nothing is posted here. The cards wait for a person; send.ts posts an approved LinkedIn or Facebook text. Instagram,
//     TikTok and YouTube are hand-over cards (channel social_script). There is no Reddit draft.
//   - One article a day at most, once per format for ever: the row in social_stories is written before the first card, so
//     an interrupted job loses a card rather than asking twice.
//   - A piece that fails the checks twice gets no card. An article that gives no usable piece is not tried again in this
//     format; nor is one the model declines or cannot answer in the asked form (SPENT), or it would come first again every
//     day. After any other failed call (no answer, limit, access) without a usable piece nothing is written: the article
//     comes up again on the next day.
//   - The cards close after TTL_DAYS without an answer, so at most a few days of them wait at a time.
//   - Runs, results and logs hold ids, codes and counts, never a text.

import { FORMATS, postLink, SOCIAL_CARDS_NOTE, type Format } from './formats';
import { DEFAULT_TENANT_ID, readFlag } from '../agents/flags';
import { monthlyCapReached } from '../agents/monthly-cap';
import storyPrompt from '../agents/prompts/social_drafts/story.v1.md';
import storySchema from '../agents/prompts/social_drafts/story.v1.schema.json';
import { loadPrompt, registerPromptSource, selectPrompt } from '../agents/prompts/registry';
import { addUsage, EMPTY_USAGE, MONTHLY_CAP, type UsageAcc } from '../agents/runs';
import { InlineResult } from '../cron/inline-result';
import { createDraft, type NewDraft } from '../drafts/index';
import type { OpsEnv } from '../env';
import type { JsonSchemaObject, LlmFailure, Ports } from '../ports/index';
import { candidates, isDue, perWeek, type Candidate } from './pick';
import { facebookConnected, SOCIAL_DRAFTS_FLAG } from './send';
import { ARTICLE_MIN, carouselBody, checkedStory, factsOf, PIECES, postBody, sourceOf, storyInput, videoBody, type Facts, type Source, type Story } from './text';

registerPromptSource('social_drafts.story@v1', storyPrompt, storySchema as Record<string, unknown>);

export const SOCIAL_DRAFTS_AGENT = 'social_drafts' as const;
/** A post belongs to its day: its card closes after this many days. */
export const TTL_DAYS = 3;
/** Articles looked at in one run until one has enough text. */
const LOOK_MAX = 5;
/** The numbers graphic needs at least this many different numbers. */
const NUMBERS_MIN = 4;
/** Failures that belong to the article; the others (also 429 and 4xx, which are not retryable either) hit every article. */
const SPENT: ReadonlySet<LlmFailure['code']> = new Set<LlmFailure['code']>(['refusal', 'max_tokens', 'schema']);

interface Chosen {
  article: Candidate;
  row: { posted_to_linkedin: boolean | null; posted_to_facebook: boolean | null };
  format: Format;
  source: Source;
  facts: Facts;
}

const remember = (ports: Ports, runId: string, articleId: string, format: Format, status: 'drafted' | 'refused' | 'unusable') =>
  ports.db.insert('social_stories', { article_id: articleId, format, status, agent_run_id: runId, created_at: ports.clock.now().toISOString() }, { onConflict: ['article_id', 'format'], ignoreDuplicates: true, returning: 'id' });

async function choose(ports: Ports, runId: string): Promise<Chosen | null> {
  for (const article of (await candidates(ports.db)).slice(0, LOOK_MAX)) {
    const [row] = await ports.db.select<{ content: string | null; posted_to_linkedin: boolean | null; posted_to_facebook: boolean | null }>('articles', {
      columns: 'content,posted_to_linkedin,posted_to_facebook', filters: [['id', 'eq', article.id], ['status', 'eq', 'published']], limit: 1,
    });
    if (!row) continue;
    const source = sourceOf(article.title, row.content ?? '');
    const facts = factsOf(source);
    const format = article.formats.find((f) => f !== 'numbers' || facts.numbers.size >= NUMBERS_MIN);
    if (source.text.length >= ARTICLE_MIN && format) return { article, row, format, source, facts };
    // Remembered, or it would come first again every day.
    await remember(ports, runId, article.id, article.formats[0], 'unusable');
  }
  return null;
}

/** The cards of a story, in the order they are shown. */
export function cardsOf(o: { article: Pick<Candidate, 'id' | 'slug' | 'title'>; format: Format; story: Story; origin: string; facebook: boolean; posted?: { linkedin?: boolean; facebook?: boolean } }): NewDraft[] {
  const { article, format, story } = o;
  const link = (p: Parameters<typeof postLink>[2]) => postLink(o.origin, article.slug, p, format);
  const base = (key: string, more: Array<{ label: string; value: string }>) => ({
    source: SOCIAL_DRAFTS_AGENT,
    dedupe_key: `${article.id}:${format}${key}`,
    title: article.title,
    language: 'en',
    details: [{ label: 'Format', value: FORMATS[format] }, ...more, { label: 'Please check', value: SOCIAL_CARDS_NOTE }],
    subject_type: 'article',
    subject_id: article.id,
    meta: { article_id: article.id, slug: article.slug, format, ttl_days: TTL_DAYS },
  });
  const post = (channel: 'linkedin_post' | 'facebook_post', platform: 'linkedin' | 'facebook', target: string, target_url: string, before: boolean | undefined): NewDraft | null => {
    if (!story.linkedin) return null;
    const url = link(platform);
    const b = base('', [{ label: 'Link preview', value: article.title }, ...(before ? [{ label: 'Note', value: 'This article was posted there before' }] : [])]);
    return { ...b, channel, target, target_url, body: postBody(story.linkedin, url), meta: { ...b.meta, link: url, preview: article.title } };
  };
  const cards: Array<NewDraft | null> = [
    post('linkedin_post', 'linkedin', 'LinkedIn company page', 'https://www.linkedin.com/', o.posted?.linkedin),
    o.facebook ? post('facebook_post', 'facebook', 'Facebook page', 'https://www.facebook.com/', o.posted?.facebook) : null,
    story.video && {
      ...base(':video', []), channel: 'social_script', target: 'TikTok and YouTube Shorts, video script', target_url: 'https://www.tiktok.com/upload',
      body: videoBody(story.video, format, { tiktok: link('tiktok'), youtube: link('youtube') }),
    },
    story.carousel && {
      ...base(':carousel', []), channel: 'social_script', target: 'Instagram, carousel', target_url: 'https://www.instagram.com/',
      body: carouselBody(story.carousel, format, link('instagram')),
    },
  ];
  return cards.filter((c): c is NewDraft => c !== null);
}

export async function runSocialDrafts(env: OpsEnv, ports: Ports, o: { date: string; run_id: string }): Promise<InlineResult> {
  let usage: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  const end = (status: 'succeeded' | 'skipped' | 'failed', output: Record<string, unknown>, error?: string): InlineResult => new InlineResult({ status, output, ...(error ? { error } : {}) }, usage);
  const flag = await readFlag(env, SOCIAL_DRAFTS_FLAG);
  if (!flag.enabled) return end('skipped', { result: 'flag_off' });
  if (!isDue(o.date, perWeek(flag.value))) return end('skipped', { result: 'not_due' });
  if (await monthlyCapReached(env, ports, SOCIAL_DRAFTS_FLAG, flag)) return end('skipped', { result: MONTHLY_CAP }, MONTHLY_CAP);
  const chosen = await choose(ports, o.run_id);
  if (!chosen) return end('succeeded', { result: 'no_article' });

  const { article, format, source, facts } = chosen;
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const about = { article_id: article.id, format };
  try {
    const prompt = await loadPrompt(selectPrompt('social_drafts.story', flag));
    const story: Story = { linkedin: null, video: null, carousel: null };
    let problems: ReturnType<typeof checkedStory>['problems'] = {};
    for (let attempt = 1; attempt <= 2; attempt++) {
      const r = await ports.llm.call({
        prompt: prompt.id,
        route: prompt.entry.route,
        system: prompt.system,
        user: [{ type: 'text', text: storyInput(source, format, Object.entries(problems).map(([piece, code]) => `${piece}: ${code}`)) }],
        schema: prompt.schema as unknown as JsonSchemaObject,
        maxTokens: prompt.entry.max_tokens,
        meta: { agent: SOCIAL_DRAFTS_AGENT, run_id: o.run_id, tenant_id: tenant, step: 'story' },
      });
      if (r.usage) usage = addUsage(usage, r.usage, 'story');
      if (!r.ok) {
        // What the first answer gave is used; without it the day has no draft.
        if (PIECES.some((piece) => story[piece])) break;
        if (SPENT.has(r.code)) await remember(ports, o.run_id, article.id, format, 'refused');
        return end('failed', about, `llm_${r.code}`);
      }
      const checked = checkedStory(r.value, facts);
      const still: typeof problems = {};
      for (const piece of PIECES) {
        if (story[piece]) continue;
        if (checked.story[piece]) Object.assign(story, { [piece]: checked.story[piece] });
        else still[piece] = checked.problems[piece];
      }
      problems = still;
      if (Object.keys(problems).length === 0) break;
    }
    const refused = Object.keys(problems).length > 0 ? { refused: problems } : {};
    const cards = cardsOf({ article, format, story, origin: env.SITE_ORIGIN, facebook: facebookConnected(env), posted: { linkedin: chosen.row.posted_to_linkedin === true, facebook: chosen.row.posted_to_facebook === true } });
    await remember(ports, o.run_id, article.id, format, cards.length > 0 ? 'drafted' : 'refused');
    if (cards.length === 0) return end('succeeded', { result: 'refused', ...about, ...refused });

    let made = 0;
    for (const card of cards) {
      const draft = () => createDraft(env, ports, { ...card, parent_run_id: o.run_id, trigger: 'cron', tenant_id: tenant });
      // createDraft() may be repeated: the second call finishes what the first one left.
      const ok = await draft().catch(draft).then(() => true, () => false);
      if (ok) made++;
    }
    const output = { result: 'drafted', ...about, cards: made, ...refused };
    return made === cards.length ? end('succeeded', output) : end('failed', output, 'card_failed');
  } catch {
    // Not thrown: the run keeps what the model call cost.
    return end('failed', about, 'draft_failed');
  }
}
