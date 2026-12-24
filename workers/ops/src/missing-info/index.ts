// Questions about what is missing in a request (roadmap WP 4.3). askForMissing() is called for the business event
// rfq_received, so for the quote form, mail and every later channel alike; it is safe to run twice.
//
//   switch agent.missing_info -> request -> missing points (fixed rules, workers/shared/src/business/missing-info.ts)
//   -> recipient (recipient.ts) -> wording (text.ts) -> a draft of channel missing_info; send.ts sends it after the yes
//
// Rules
//   - Nothing reaches the customer without an approval.
//   - Once per state of a request: the draft's key is the request and a hash of its missing points. The same gaps are
//     never asked twice, whatever became of the first draft.
//   - Not for a request that was quoted already, and not for an automatic sender.
//   - The model words the questions only. Off, capped, failed or refused by the checks: the fixed text is used.
//   - Runs, results and logs hold ids, point codes and outcomes only.

import { factsOfRequest, type FactFile, type RequestFacts } from '../../../shared/src/business/request-facts';
import { missingPoints, missingState, missingText } from '../../../shared/src/business/missing-info';
import { requestLanguage, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import { UUID_RE } from '../../../shared/src/agent-api';
import { maskEmail } from '../agents/cards/index';
import { readFlag, type AgentFlag } from '../agents/flags';
import { sha256hex } from '../agents/ids';
import { monthlyCapReached } from '../agents/monthly-cap';
import questionsPrompt from '../agents/prompts/missing_info/questions.v1.md';
import questionsSchema from '../agents/prompts/missing_info/questions.v1.schema.json';
import { loadPrompt, registerPromptSource, selectPrompt } from '../agents/prompts/registry';
import { addUsage, applyDailyCap, checkpointRun, closeRun, EMPTY_USAGE, isFinal, mergeUsage, openRun, usageFromRow, type UsageAcc } from '../agents/runs';
import { wasQuoted } from '../business/row-events';
import { getRun } from '../db/repos/agent-runs';
import { getInboundEmail, type InboundEmailRow } from '../db/repos/inbound-emails';
import { createDraft } from '../drafts/index';
import { draftByKey } from '../drafts/store';
import type { OpsEnv } from '../env';
import type { JsonSchemaObject, Ports } from '../ports/index';
import { automaticMail, contactOf, recipientProblem, threadHeaders, wroteIt } from './recipient';
import { MISSING_INFO_FLAG, RFQ_COLUMNS } from './send';
import { checkedQuestions, mailBody, mailSubject, pointsForText, questionsInput, type Point } from './text';

registerPromptSource('missing_info.questions@v1', questionsPrompt, questionsSchema as Record<string, unknown>);

export type AskOutcome =
  | 'bad_input' | 'flag_off' | 'request_gone' | 'already_quoted' | 'complete' | 'asked_before' | 'daily_cap' | 'drafted'
  | 'no_recipient' | 'automatic_address' | 'automatic_mail' | 'mail_gone';

/** Files of a request: those of its mail (the copies may not be stored yet), else the uploaded ones. */
async function filesOf(ports: Ports, rfq: Record<string, unknown>, inbound: InboundEmailRow | null): Promise<FactFile[]> {
  const stored = await ports.db.select<Record<string, unknown>>('rfq_files', { columns: 'id,file_name,part_id', filters: [['rfq_id', 'eq', String(rfq.id)]], limit: 500 });
  const files: FactFile[] = stored.map((f) => ({ id: String(f.id), name: String(f.file_name ?? ''), part_id: typeof f.part_id === 'string' ? f.part_id : null }));
  const parts = Array.isArray(rfq.parts_details) ? (rfq.parts_details as Array<{ id?: string; original_values?: { attachment_refs?: unknown } }>) : [];
  for (const a of inbound?.attachments ?? []) {
    if (a.inline || files.some((f) => f.name === a.filename)) continue;
    const owner = parts.find((p) => Array.isArray(p.original_values?.attachment_refs) && p.original_values.attachment_refs.includes(a.n));
    files.push({ name: a.filename, part_id: owner?.id ?? null });
  }
  return files;
}

async function languageFor(ports: Ports, rfq: Record<string, unknown>, inbound: InboundEmailRow | null): Promise<CustomerLanguage> {
  const [source] = await ports.db.select<{ language: string | null }>('lead_attribution', { columns: 'language', filters: [['subject_type', 'eq', 'rfq'], ['subject_id', 'eq', String(rfq.id)]], limit: 1 });
  return requestLanguage({ language: source?.language ?? inbound?.parsed?.language, partsDetails: rfq.parts_details, country: rfq.country });
}

async function wording(env: OpsEnv, ports: Ports, flag: AgentFlag, run_id: string, tenant: string, language: CustomerLanguage, points: readonly Point[]) {
  let usage: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  try {
    if (await monthlyCapReached(env, ports, MISSING_INFO_FLAG, flag)) return { questions: null, usage, by: 'fixed_cap' };
    const prompt = await loadPrompt(selectPrompt('missing_info.questions', flag));
    const r = await ports.llm.call({
      prompt: prompt.id,
      route: prompt.entry.route,
      system: prompt.system,
      user: [{ type: 'text', text: questionsInput(language, points) }],
      schema: prompt.schema as unknown as JsonSchemaObject,
      maxTokens: prompt.entry.max_tokens,
      meta: { agent: 'missing_info', run_id, tenant_id: tenant, step: 'questions' },
    });
    if (r.usage) usage = addUsage(usage, r.usage, 'questions');
    const questions = r.ok ? checkedQuestions(r.value, points) : null;
    return { questions, usage, by: questions ? 'model' : r.ok ? 'fixed_refused' : 'fixed_failed' };
  } catch {
    return { questions: null, usage, by: 'fixed_failed' };
  }
}

export async function askForMissing(env: OpsEnv, ports: Ports, rfqId: string, o: { last?: boolean } = {}): Promise<AskOutcome> {
  if (!UUID_RE.test(rfqId ?? '')) return 'bad_input';
  const { db } = ports;
  // The cheap answer first: the switch is off for every request until the owner turns it on.
  if (!(await readFlag(env, MISSING_INFO_FLAG)).enabled) return 'flag_off';
  const rfq = (await db.select<Record<string, unknown>>('rfqs', { columns: RFQ_COLUMNS, filters: [['id', 'eq', rfqId]], limit: 1 }))[0];
  if (!rfq) return 'request_gone';
  const tenant = String(rfq.tenant_id ?? env.AGENT_TENANT_ID);
  const flag = await readFlag(env, MISSING_INFO_FLAG, tenant);
  if (!flag.enabled) return 'flag_off';

  const inbound = typeof rfq.inbound_email_id === 'string' ? await getInboundEmail(db, rfq.inbound_email_id) : null;
  const facts: RequestFacts = factsOfRequest(rfq, await filesOf(ports, rfq, inbound));
  const missing = missingPoints(facts);
  if (missing.length === 0) return 'complete';
  const key = `${rfqId}:${(await sha256hex(missingState(missing))).slice(0, 16)}`;
  const known = await draftByKey(db, 'missing_info', key);
  // A draft without its card is finished by createDraft() below.
  if (known?.agent_run_id) return 'asked_before';
  if (await wasQuoted(db, rfqId, rfq)) return 'already_quoted';

  const contact = await contactOf(db, rfq);
  const problem = recipientProblem(env, contact.email);
  if (problem || !contact.email) return problem ?? 'no_recipient';
  const own = wroteIt(inbound, contact.email) ? inbound : null;
  if (own) {
    const auto = await automaticMail(ports, own);
    if (auto) return auto;
  }
  const inThread = own !== null && threadHeaders(own) !== null;

  const run = await openRun(db, { agent: 'missing_info', trigger: 'queue', idempotency_key: `missing_info:${key}`, subject_type: 'rfq', subject_id: rfqId, tenant_id: tenant });
  if (!run.created && isFinal(run.status)) return 'asked_before';
  // A second attempt keeps the cost the first one recorded.
  const before = run.created ? null : await getRun(db, run.run_id);
  let usage: UsageAcc = before ? usageFromRow(before) : { ...EMPTY_USAGE, by_step: {} };
  try {
    if (await applyDailyCap(env, ports, { run_id: run.run_id, agent: 'missing_info', flag })) return 'daily_cap';
    const language = await languageFor(ports, rfq, inbound);
    const points = pointsForText(missing, facts.parts);
    const number = String(rfq.rfq_number ?? '');
    const worded = await wording(env, ports, flag, run.run_id, tenant, language, points);
    usage = mergeUsage(usage, worded.usage);
    const company = typeof rfq.company_name === 'string' ? rfq.company_name.trim() : '';
    const { draft_id } = await createDraft(env, ports, {
      channel: 'missing_info',
      source: 'missing_info',
      dedupe_key: key,
      title: [number, company].filter(Boolean).join(' · ') || 'Request',
      subject: mailSubject(language, number, inThread && own ? own.subject : null),
      body: mailBody({ language, name: contact.name, number, points, questions: worded.questions }),
      target: maskEmail(contact.email),
      language,
      details: [
        { label: 'Missing', value: missingText(missing, facts.parts.length) },
        { label: 'Goes out as', value: inThread ? 'reply in the mail thread' : 'new mail' },
        { label: 'Language', value: language },
      ],
      subject_type: 'rfq',
      subject_id: rfqId,
      meta: { thread: inThread },
      parent_run_id: run.run_id,
      trigger: 'queue',
      tenant_id: tenant,
    });
    await closeRun(db, run.run_id, { status: 'succeeded', output: { rfq_id: rfqId, draft_id, points: missing.map((p) => p.code), wording: worded.by, thread: inThread } }, usage);
    return 'drafted';
  } catch (error) {
    if (o.last) await closeRun(db, run.run_id, { status: 'failed', error: 'draft_failed' }, usage);
    else await checkpointRun(db, run.run_id, usage);
    throw error;
  }
}
