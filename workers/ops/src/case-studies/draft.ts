// Drafts the article of a case study (roadmap WP 7.4): the consumer of agent-events 'case-study'.
//
// Rules
//   - One run per draft (agent 'case_studies', key '<study>:<number of the draft>'), at most two model calls, behind the
//     flag, the monthly cap and the daily cap. A run that a switch or the monthly cap stopped is taken up again.
//   - The model gets the lines of facts the customer allows, without his name and without the lead time, inside
//     <order_facts>. They are fixed words and numbers (facts.ts): no text of the customer reaches the model.
//   - The list of facts under the text is written by code. The text is checked (check.ts); one that fails is asked for
//     once more with the reasons in fixed words, and then given up: the study keeps the reason and staff can ask for
//     another draft on the order page.
//   - The draft waits on a card (channel case_study); approving it publishes it (publish.ts).
//   - agent_runs and log lines carry ids and codes only.

import { UUID_RE } from '../../../shared/src/agent-api';
import { consentEmail } from '../../../shared/src/business/consent';
import { readFlag } from '../agents/flags';
import { monthlyCapReached } from '../agents/monthly-cap';
import { loadPrompt, registerPromptSource, selectPrompt } from '../agents/prompts/registry';
import { addUsage, applyDailyCap, checkpointRun, closeRun, EMPTY_USAGE, isFinal, openRun, usageFromRow } from '../agents/runs';
import { hasConsent } from '../business/records';
import type { Db } from '../db/postgrest';
import { getRun, patchRun } from '../db/repos/agent-runs';
import { createDraft, withdrawDraft } from '../drafts/index';
import type { OpsEnv } from '../env';
import { orderFacts } from '../orders/facts';
import type { JsonSchemaObject, LlmContent, Ports } from '../ports/index';
import type { AgentEventV1 } from '../queues/messages';
import draftPrompt from '../agents/prompts/case_studies/draft.v1.md';
import draftSchema from '../agents/prompts/case_studies/draft.v1.schema.json';
import { cleanText, STUDY_PROBLEMS, studyProblems, type StudyProblem } from './check';
import { hasNda } from './eligible';
import { factLines, studyFacts } from './facts';
import { forbiddenNames } from './publish';
import { CASE_FLAG, moveStudy, permissionsOf, photosOf, studyById, type CaseStudyRow } from './rows';
import { studyBody } from './study';

registerPromptSource('case_studies.draft@v1', draftPrompt, draftSchema as Record<string, unknown>);

export const CASE_AGENT = 'case_studies' as const;
/** Attempts of one message (queues/agent-events.ts). */
const LAST_ATTEMPT = 4;
export const PAUSED: ReadonlySet<string> = new Set(['flag_off', 'monthly_cap']);

interface DraftAnswer {
  title: string;
  text: string;
}
export type CaseStudyMessage = Extract<AgentEventV1, { type: 'case-study' }>;

export const runKey = (s: Pick<CaseStudyRow, 'id' | 'draft_no'>): string => `${s.id}:${s.draft_no}`;
export const isPausedRun = (run: { status: string; error: string | null }): boolean => run.status === 'skipped' && PAUSED.has(run.error ?? '');

/** Pure: the user turn. `refused` = why the draft before was not used, in our own words. */
export function factsContent(facts: readonly string[], refused: readonly StudyProblem[] = []): LlmContent[] {
  const user: LlmContent[] = [{ type: 'text', text: ['<order_facts>', ...facts, '</order_facts>'].join('\n') }];
  if (refused.length > 0) user.push({ type: 'text', text: `An earlier draft was refused because ${refused.map((p) => STUDY_PROBLEMS[p]).join('; ')}. Write a new one.` });
  return user;
}

export async function handleCaseStudy(env: OpsEnv, ports: Ports, m: CaseStudyMessage, attempts: number): Promise<string> {
  if (!UUID_RE.test(m.study_id ?? '') || !UUID_RE.test(m.tenant_id ?? '')) return 'bad_input';
  const { db } = ports;
  const flag = await readFlag(env, CASE_FLAG, m.tenant_id);
  const study = await studyById(db, m.study_id);
  const stop = async (reason: 'flag_off' | 'not_needed' | 'monthly_cap'): Promise<string> => {
    if (attempts > 1 && study) await closeOpenRun(db, study, { status: 'skipped', error: reason });
    return reason;
  };
  if (!flag.enabled) return stop('flag_off');
  if (!study || study.status !== 'agreed' || study.reason !== null) return stop('not_needed');
  const order = study.order_id ? await orderFacts(db, study.order_id) : null;
  const email = consentEmail(study.email ?? '');
  if (!order || !email || !(await hasConsent(db, email, 'case_study')) || (await hasNda(db, order.rfq_id))) return stop('not_needed');
  const photos = study.allow_photos ? await photosOf(db, study.id) : [];
  if (photos.length === 0 && !study.without_photos) return stop('not_needed');
  if (await monthlyCapReached(env, ports, CASE_FLAG, flag)) return stop('monthly_cap');

  const allowed = permissionsOf(study);
  const facts = await studyFacts(db, order);
  const lines = factLines(facts, allowed, study.customer_name);
  // Without the name and the lead time, which only the list under the text carries.
  const forModel = factLines(facts, { ...allowed, name: false, lead_time: false }, null);
  const prompt = selectPrompt('case_studies.draft', flag);
  const run = await openRun(db, { agent: CASE_AGENT, trigger: 'queue', idempotency_key: runKey(study), subject_type: 'case_study', subject_id: study.id, prompt_version: prompt, tenant_id: m.tenant_id });
  const row = run.created ? null : await getRun(db, run.run_id);
  const paused = row !== null && isPausedRun(row);
  if (isFinal(run.status) && !paused) return 'exists';
  if (!run.created && !paused && attempts === 1) return 'running';
  if (paused) await patchRun(db, run.run_id, { status: 'running', error: null, finished_at: null, prompt_version: prompt, ...(Number(row.llm_calls) > 0 ? {} : { started_at: ports.clock.now().toISOString() }) });
  if ((run.created || paused) && (await applyDailyCap(env, ports, { run_id: run.run_id, agent: CASE_AGENT, flag }))) return 'daily_cap';
  let acc = row ? usageFromRow(row) : { ...EMPTY_USAGE, by_step: {} };

  const forbidden = await forbiddenNames(db, order, { ...study, allow_name: false });
  const loaded = await loadPrompt(prompt);
  let refused: StudyProblem[] = [];
  let done: { title: string; text: string } | null = null;
  for (let k = 1; k <= 2 && !done; k++) {
    const step = k === 1 ? 'draft' : 'draft-2';
    const r = await ports.llm.call<DraftAnswer>({
      prompt,
      route: loaded.entry.route,
      system: loaded.system,
      user: factsContent(forModel, refused),
      schema: loaded.schema as unknown as JsonSchemaObject,
      maxTokens: loaded.entry.max_tokens,
      meta: { agent: CASE_AGENT, run_id: run.run_id, tenant_id: m.tenant_id, step },
    });
    if (!r.ok) {
      if (r.usage) acc = addUsage(acc, r.usage, step);
      if ((r.retryable || r.code === 'budget') && attempts < LAST_ATTEMPT) {
        await checkpointRun(db, run.run_id, acc);
        throw new Error(`llm_unavailable: ${r.code}`);
      }
      await closeRun(db, run.run_id, { status: 'failed', error: `llm_${r.code}` }, acc);
      await moveStudy(db, study.id, ['agreed'], { reason: 'draft_failed' });
      return 'failed';
    }
    acc = addUsage(acc, r.usage, step);
    const title = cleanText(r.value.title).replace(/\n+/g, ' ');
    const text = cleanText(r.value.text);
    refused = studyProblems({ title, text, facts: forModel, forbidden, drafted: true });
    if (refused.length === 0) done = { title, text };
  }
  if (!done) {
    await closeRun(db, run.run_id, { status: 'skipped', error: 'no_usable_text', output: { reason: 'no_usable_text', problems: [...refused] } }, acc);
    await moveStudy(db, study.id, ['agreed'], { reason: 'no_usable_text' });
    return 'no_usable_text';
  }
  await checkpointRun(db, run.run_id, acc);

  const draft = await createDraft(env, ports, {
    channel: 'case_study',
    source: 'case_studies',
    dedupe_key: runKey(study),
    title: [order.number, order.company].filter(Boolean).join(' \u00b7 '),
    subject: done.title,
    body: studyBody(done.text, lines),
    target: 'the website, in English first',
    language: 'en',
    details: [
      { label: 'Customer', value: allowed.name && study.customer_name ? 'may be named' : 'anonymous: do not add the name' },
      { label: 'Photos', value: photos.length === 0 ? 'none' : String(photos.length) },
      ...(allowed.logo ? [{ label: 'Logo', value: 'may be shown; the system does not place one' }] : []),
      { label: 'Check', value: 'look at the photos on the order page before you approve' },
    ],
    ...(order.rfq_id ? { subject_type: 'rfq', subject_id: order.rfq_id } : { subject_type: 'order', subject_id: order.id }),
    meta: { study_id: study.id, order_id: order.id },
    parent_run_id: run.run_id,
    trigger: 'queue',
    tenant_id: m.tenant_id,
  });
  if (!(await moveStudy(db, study.id, ['agreed'], { status: 'drafted', study_draft_id: draft.draft_id }))) {
    // The consent was taken back meanwhile.
    await withdrawDraft(ports, 'case_study', runKey(study), 'Withdrawn: the consent was taken back');
    await closeRun(db, run.run_id, { status: 'skipped', error: 'not_needed' }, acc);
    return 'not_needed';
  }
  await closeRun(db, run.run_id, { status: 'succeeded', output: { draft_id: draft.draft_id } }, acc);
  return 'drafted';
}

async function closeOpenRun(db: Db, study: CaseStudyRow, outcome: { status: 'skipped' | 'failed'; error: string }): Promise<void> {
  const rows = await db.select<{ id: string; status: string }>('agent_runs', { columns: 'id,status', filters: [['agent', 'eq', CASE_AGENT], ['idempotency_key', 'eq', runKey(study)]], limit: 1 });
  if (rows[0]?.status !== 'running') return;
  const row = await getRun(db, rows[0].id);
  await closeRun(db, rows[0].id, outcome, row ? usageFromRow(row) : { ...EMPTY_USAGE, by_step: {} });
}

/** The last attempt threw: the run does not stay 'running', and staff can ask for another draft. */
export async function failCaseStudy(ports: Ports, m: CaseStudyMessage): Promise<void> {
  const study = await studyById(ports.db, m.study_id);
  if (!study) return;
  await closeOpenRun(ports.db, study, { status: 'failed', error: 'draft_failed' });
  await moveStudy(ports.db, study.id, ['agreed'], { reason: 'draft_failed' });
}
