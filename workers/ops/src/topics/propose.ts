// The weekly topic proposals (roadmap WP 7.1): titles for new articles from real questions, each a card the owner decides.
// Flag agent.content_daily, value.topics.
//
//   runTopicProposals(env, ports, o)   the job of the schedule (Mondays, after the Search Console report)
//                                      (what an approval does: accept.ts)
//
// Rules
//   - Nothing enters article_titles without an approval. A title is proposed once: what was rejected or ran out never
//     comes back with the same subject.
//   - The model words titles from the cleaned inputs (clean.ts); code checks each one: form, no name of a company, no
//     claim, no number that was not asked for, a topic group of the rotation, and no subject the website has.
//   - With agent.site_index on the search index is asked as well; without it, or when it does not answer, the rule on
//     titles and slugs stands alone.
//   - The inputs go to the model as JSON in a data block. The card shows the wording of searches only; what a person wrote
//     (chat, request, post, call) is counted there and kept, cleaned, in drafts.meta: a card is copied into agent_runs.output.
//   - The model run is a run of its own under the job's, so its cost counts against the monthly limit.

import promptText from '../agents/prompts/content_daily/topics.v1.md';
import promptSchema from '../agents/prompts/content_daily/topics.v1.schema.json';
import { loadPrompt, registerPromptSource, selectPrompt } from '../agents/prompts/registry';
import { addUsage, closeRun, EMPTY_USAGE, openRun, type UsageAcc } from '../agents/runs';
import { MONTHLY_CAP } from '../agents/monthly-cap';
import { contentFlag, engineCapReached, engineSettings, TOPICS_AGENT } from '../content/engine';
import { errorCode, tenantOf } from '../content/flag';
import { generateSlug, SILO_ROTATION } from '../content/generate-en';
import { createDraft } from '../drafts/index';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { makeSiteVectors, type SiteVectors } from '../site-index/vectors';
import { oneLine } from '../article-review/segments';
import { titleProblem } from './accept';
import { duplicateOf, overlap, subjectOf } from './duplicates';
import { existingTitles, nearestPage, SAME_PAGE_SCORE } from './existing';
import { topicInputs, type TopicInput } from './inputs';

registerPromptSource('content_daily.topics@v1', promptText, promptSchema as Record<string, unknown>);

export const TOPICS_PER_WEEK = 5;
/** So many proposals without a decision: no new ones. */
const WAITING_MAX = 10;
const EXISTING_SHOWN = 80;
export function userText(inputs: readonly TopicInput[], existing: readonly string[]): string {
  // The nearest titles first: the model needs to see what is taken, not everything.
  const words = subjectOf(inputs.map((i) => i.text).join(' '));
  const shown = existing.map((t) => ({ t, n: overlap(subjectOf(t), words).shared })).sort((a, b) => b.n - a.n).slice(0, EXISTING_SHOWN).map((x) => x.t);
  const data = { wanted: TOPICS_PER_WEEK, groups: SILO_ROTATION, existing: shown, inputs: inputs.map((i, n) => ({ n: n + 1, source: i.source, count: i.count, text: i.text })) };
  return `<questions>\n${JSON.stringify(data, null, 1).replace(/</g, '\\u003c')}\n</questions>`;
}

const SOURCE_WORDS: Readonly<Record<TopicInput['source'], string>> = { search: 'Google search', chat: 'Website chat', request: 'Request', lead: 'Public post', call: 'Phone call' };
const inputLine = (i: TopicInput): string => {
  if (i.source !== 'search') return i.count === 1 ? 'asked once' : `asked ${i.count} times`;
  return `${i.text} (shown ${i.count} times${i.position === undefined ? '' : `, position ${Math.round(i.position)}`})`;
};

type Topic = { title: string; group: string; inputs: number[] };

export interface TopicDeps {
  run_id: string;
  week: string;
  vectors?: () => SiteVectors;
}

export async function runTopicProposals(env: OpsEnv, ports: Ports, o: TopicDeps): Promise<Record<string, unknown>> {
  const { db } = ports;
  const flag = await contentFlag(env);
  if (!engineSettings(flag).topics) return { skipped: 'flag_off' };
  const waiting = await db.select('drafts', { columns: 'id', filters: [['channel', 'eq', 'article_topic'], ['status', 'in', ['pending', 'approved']]], limit: WAITING_MAX });
  if (waiting.length >= WAITING_MAX) return { skipped: 'proposals_waiting' };
  const existing = await existingTitles(db);
  const { inputs, counts, failed } = await topicInputs(db, ports.clock.now(), existing);
  const base = { inputs: counts, ...(failed.length > 0 ? { sources_not_read: failed } : {}) };
  if (inputs.length === 0) return { ...base, proposed: 0 };
  if (await engineCapReached(env, ports, flag)) return { ...base, skipped: MONTHLY_CAP };

  const run = await openRun(db, { agent: TOPICS_AGENT, trigger: 'workflow', idempotency_key: `${TOPICS_AGENT}:${o.week}:model`, parent_run_id: o.run_id, tenant_id: tenantOf(env) });
  if (!run.created) return { ...base, skipped: 'exists' };
  let acc: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  const meta = { agent: TOPICS_AGENT, run_id: run.run_id, tenant_id: tenantOf(env), step: 'topics' };
  try {
    const prompt = await loadPrompt(selectPrompt('content_daily.topics', flag));
    const ask = async (): Promise<Topic[]> => {
      const res = await ports.llm.call<{ topics: Topic[] }>({ prompt: prompt.id, route: prompt.entry.route, system: prompt.system, user: [{ type: 'text', text: userText(inputs, existing) }], schema: prompt.schema as never, maxTokens: prompt.entry.max_tokens, meta });
      if (res.usage) acc = addUsage(acc, res.usage, 'topics');
      if (!res.ok) throw Object.assign(new Error(`llm_${res.code}`), { retryable: res.retryable });
      return Array.isArray(res.value.topics) ? res.value.topics : [];
    };
    const topics = await ask().catch((e) => {
      if ((e as { retryable?: boolean }).retryable) return ask();
      throw e;
    });

    const refused: Record<string, number> = {};
    const refuse = (why: string): void => void (refused[why] = (refused[why] ?? 0) + 1);
    const taken = [...existing];
    let proposed = 0;
    for (const t of topics.slice(0, TOPICS_PER_WEEK)) {
      const title = oneLine(String(t.title ?? '')).replace(/\.$/, '');
      const based = [...new Set(Array.isArray(t.inputs) ? t.inputs : [])].map((n) => inputs[n - 1]).filter((i): i is TopicInput => i !== undefined);
      const problem = based.length === 0 ? 'no_input' : !SILO_ROTATION.includes(t.group) ? 'group' : titleProblem(title, based.map((i) => i.text)) ?? (duplicateOf(title, taken) ? 'duplicate' : null);
      if (problem) {
        refuse(problem);
        continue;
      }
      const near = await nearestPage(env, ports, o.vectors ?? (() => makeSiteVectors(env)), title, { ...meta, step: 'topics-near' }, (u) => { acc = addUsage(acc, u, 'topics-near'); });
      if (near && near.score >= SAME_PAGE_SCORE) {
        refuse('duplicate_page');
        continue;
      }
      await createDraft(env, ports, {
        channel: 'article_topic',
        source: TOPICS_AGENT,
        dedupe_key: generateSlug(title),
        title: `Article topic: ${title}`,
        body: title,
        language: 'en',
        details: [
          { label: 'Topic group', value: t.group },
          ...based.slice(0, 4).map((i) => ({ label: SOURCE_WORDS[i.source], value: inputLine(i) })),
          ...(near ? [{ label: 'Nearest page', value: `${near.title} (${near.url})` }] : []),
        ],
        meta: { group: t.group, week: o.week, asked: based.map((i) => ({ source: i.source, text: i.text })) },
        parent_run_id: run.run_id,
        trigger: 'cron',
        tenant_id: tenantOf(env),
      });
      taken.push(title);
      proposed++;
    }
    const out = { ...base, offered: topics.length, proposed, ...(Object.keys(refused).length > 0 ? { refused } : {}) };
    await closeRun(db, run.run_id, { status: 'succeeded', output: out }, acc);
    return out;
  } catch (e) {
    await closeRun(db, run.run_id, { status: 'failed', error: errorCode(e), output: base }, acc).catch(() => {});
    throw e;
  }
}
