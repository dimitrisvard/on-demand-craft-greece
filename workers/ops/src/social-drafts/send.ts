// Posts an approved text on the company's LinkedIn or Facebook page (draft channels linkedin_post and facebook_post,
// roadmap WP 7.3). Called only for a draft that a person approved; nothing here starts by itself.
//
// Rules
//   - Exactly the approved text is posted. LinkedIn reads some characters as markup, so they are escaped; the reader sees
//     the text of the card. The preview below the post links to the article (meta.link) under its title (meta.preview).
//   - Checked again at that moment: the switch, the access, and that the article is still published at that address.
//   - Neither platform takes an idempotency key, so idempotent is false: one attempt per approval. An answer that leaves
//     open whether the post is out (no answer, 5xx, an unknown error, a success without an id on Facebook) is thrown: the
//     card comes back with "It is not clear whether this was sent" and a person looks at the page first. Only a clear
//     refusal of the platform comes back as "Not sent".
//   - The accounts are those of the button "Post to social media" (data-plane/functions/social.ts), which stays as it is;
//     like there, a post is noted on the article, and a failed note never repeats the post.
//   - Codes and ids only in results and logs: never a text of the platform, which may repeat ours or name a person.
//
// Read on 25 December 2026: learn.microsoft.com/linkedin (Posts API: 201 with x-restli-id, article content with source and
// title, w_organization_social; versioning: 202611, a version lives at least a year; little text format: reserved
// characters) and developers.facebook.com (page feed: message, link, answer {id}; pages_manage_posts; Graph v27.0).

import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import type { DataPlaneEnv } from '../data-plane/env';
import { LINKEDIN_POSTS_URL, PROVIDER_TIMEOUT_MS } from '../data-plane/functions/social';
import type { DraftSender, SendInput, SendResult } from '../drafts/senders';
import { LOG_PREFIX, type OpsEnv } from '../env';

export const SOCIAL_DRAFTS_FLAG = 'agent.social_drafts' as const;
export const LINKEDIN_VERSION = '202611';
export const FACEBOOK_GRAPH = 'https://graph.facebook.com/v27.0';
/** Longest commentary LinkedIn takes. */
export const LINKEDIN_TEXT_MAX = 3000;

/** The accounts live among the names of the data functions; both run in this Worker. */
const accounts = (env: OpsEnv): Pick<DataPlaneEnv, 'LINKEDIN_ORG_ID' | 'LINKEDIN_ACCESS_TOKEN' | 'FACEBOOK_PAGE_ID' | 'FACEBOOK_ACCESS_TOKEN'> => env as DataPlaneEnv;

export function linkedinConnected(env: OpsEnv): boolean {
  const a = accounts(env);
  return Boolean(a.LINKEDIN_ORG_ID && a.LINKEDIN_ACCESS_TOKEN);
}

export function facebookConnected(env: OpsEnv): boolean {
  const a = accounts(env);
  return Boolean(a.FACEBOOK_PAGE_ID && a.FACEBOOK_ACCESS_TOKEN);
}

const no = (code: string): SendResult => ({ ok: false, code, retryable: false });

/** The platform's answer does not say whether the post is out. */
class Unclear extends Error {
  constructor(code: string) {
    super(`unclear: ${code}`);
    this.name = 'Unclear';
  }
}

/** LinkedIn's "little text format": every reserved character is escaped; '#' only where it does not begin a hashtag. */
export function littleText(text: string): string {
  return text.replace(/[\\|{}@[\]()<>*_~]/g, '\\$&').replace(/#/g, (_, at: number, all: string) => (/^[\p{L}\d]/u.test(all.slice(at + 1)) && (at === 0 || /\s/.test(all[at - 1])) ? '#' : '\\#'));
}

/** What stops a post before the platform is asked. */
async function refusal({ env, ports, draft }: SendInput): Promise<string | null> {
  if (!(await readFlag(env, SOCIAL_DRAFTS_FLAG)).enabled) return 'switched_off';
  const { article_id: id, slug, link, preview } = draft.meta;
  if (![id, slug, link, preview].every((v) => typeof v === 'string' && v !== '')) return 'bad_draft';
  const [article] = await ports.db.select<{ slug: string }>('articles', { columns: 'slug', filters: [['id', 'eq', id as string], ['status', 'eq', 'published']], limit: 1 });
  return article?.slug === slug ? null : 'article_gone';
}

async function note(i: SendInput, columns: Record<string, unknown>): Promise<void> {
  try {
    await i.ports.db.update('articles', { ...columns, social_posted_at: i.ports.clock.now().toISOString() }, { filters: [['id', 'eq', String(i.draft.meta.article_id)]] });
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'social post not noted on the article', { draft_id: i.draft.id }));
  }
}

export interface SocialSendDeps {
  fetch?: typeof fetch;
}

const fetchOf = (deps: SocialSendDeps): typeof fetch => deps.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

export function linkedinSender(deps: SocialSendDeps = {}): DraftSender {
  return {
    idempotent: false,
    ready: linkedinConnected,
    async send(i) {
      const { env, draft } = i;
      const account = accounts(env);
      const stop = await refusal(i);
      if (stop) return no(stop);
      if (!linkedinConnected(env)) return no('not_connected');
      if (draft.body.length > LINKEDIN_TEXT_MAX) return no('text_too_long');
      const res = await fetchOf(deps)(LINKEDIN_POSTS_URL, {
        method: 'POST',
        redirect: 'manual',
        headers: { Authorization: `Bearer ${account.LINKEDIN_ACCESS_TOKEN}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0', 'LinkedIn-Version': LINKEDIN_VERSION },
        body: JSON.stringify({
          author: `urn:li:organization:${account.LINKEDIN_ORG_ID}`,
          commentary: littleText(draft.body),
          visibility: 'PUBLIC',
          distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
          content: { article: { source: draft.meta.link, title: draft.meta.preview } },
          lifecycleState: 'PUBLISHED',
          isReshareDisabledByAuthor: false,
        }),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
      if (res.ok) {
        const ref = res.headers.get('x-restli-id') ?? undefined;
        await res.body?.cancel().catch(() => undefined);
        await note(i, { posted_to_linkedin: true, linkedin_post_id: ref ?? null });
        return { ok: true, ref };
      }
      const answer = await res.text().catch(() => '');
      if (res.status < 400 || res.status >= 500 || res.status === 408) throw new Unclear(`linkedin_${res.status}`);
      return no(/duplicate/i.test(answer) ? 'duplicate_post' : `linkedin_${res.status}`);
    },
  };
}

export function facebookSender(deps: SocialSendDeps = {}): DraftSender {
  return {
    idempotent: false,
    ready: facebookConnected,
    async send(i) {
      const { env, draft } = i;
      const account = accounts(env);
      const stop = await refusal(i);
      if (stop) return no(stop);
      if (!facebookConnected(env)) return no('not_connected');
      const res = await fetchOf(deps)(`${FACEBOOK_GRAPH}/${encodeURIComponent(String(account.FACEBOOK_PAGE_ID))}/feed`, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: draft.body, link: draft.meta.link, access_token: account.FACEBOOK_ACCESS_TOKEN }),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
      const answer = (await res.json().catch(() => null)) as { id?: unknown; error?: { code?: unknown } } | null;
      if (res.ok && typeof answer?.id === 'string') {
        await note(i, { posted_to_facebook: true, facebook_post_id: answer.id });
        return { ok: true, ref: answer.id };
      }
      const code = Number(answer?.error?.code);
      // -1, 1 and 2: "an unknown error", "temporarily unavailable"; 506: the same text again.
      if (res.status < 400 || res.status >= 500 || res.status === 408 || !Number.isInteger(code) || code <= 2) throw new Unclear(`facebook_${res.status}`);
      return no(code === 506 ? 'duplicate_post' : `facebook_${code}`);
    },
  };
}
