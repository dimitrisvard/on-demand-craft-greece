// Drafts of the channel quote_follow_up (roadmap WP 2.3, value.follow_up_confirm of agent.quote): one follow-up or the
// closing question of a quote, sent when the owner taps "Approve and send".
//
//   meta     quote_workflow_id and k, the mail number of mail-out/quote-send.ts (1-3 follow-ups, 4 closing question)
//   before   everything is read again at the tap: the flag, the quote (still waiting; for the closing question lost or
//            expired and without a known reason) and the request (neither ordered nor declined). A reply of the customer
//            withdraws the draft in the quote Workflow (withdrawDraft).
//   refused  the card comes back with the code: flag_off, quote_closed, answered, no_subject, no_recipient, config_missing,
//            other_question_today (a rating or a case study was asked for within a day; approve it again tomorrow)

import { UUID_RE } from '../../../shared/src/agent-api';
import { isConfigMissing } from '../agents/config';
import { readFlag } from '../agents/flags';
import { questionRecently } from '../case-studies/eligible';
import { getQuoteWorkflow } from '../db/repos/quote-workflows';
import { CLOSING_NO, isMailAddress, isQuoteMailNo, readContact, recordQuoteMail, sendQuoteMail, type FollowUpNo, type QuoteRef } from '../mail-out/quote-send';
import { requestState } from '../outcomes/request-state';
import { hasOutcome } from '../outcomes/store';
import { WAITING_QUOTE_STATUSES } from '../replies/match';
import type { DraftSender, SendResult } from './senders';

export const QUOTE_FOLLOW_UP_CHANNEL = 'quote_follow_up' as const;

/** One draft per quote and mail. */
export function followUpDraftKey(quoteWorkflowId: string, k: FollowUpNo | typeof CLOSING_NO): string {
  return `${quoteWorkflowId}:${k === CLOSING_NO ? 'closing' : `fu${k}`}`;
}

const refused = (code: string, retryable = false): SendResult => ({ ok: false, code, retryable });

export const quoteFollowUpSender: DraftSender = {
  // Resend answers a repeated idempotency key with the mail of the first call
  idempotent: true,
  async send({ env, ports, draft, idempotency_key }) {
    const { quote_workflow_id: id, k } = draft.meta;
    if (typeof id !== 'string' || !UUID_RE.test(id) || !isQuoteMailNo(k) || k === 0) return refused('bad_meta');
    if (!draft.subject?.trim()) return refused('no_subject');
    const quote = await getQuoteWorkflow(ports.db, id);
    if (!quote) return refused('quote_closed');
    if (!(await readFlag(env, 'agent.quote', quote.tenant_id)).enabled) return refused('flag_off');
    const statuses: readonly string[] = k === CLOSING_NO ? ['lost', 'expired'] : WAITING_QUOTE_STATUSES;
    const request = await requestState(ports.db, quote.rfq_id);
    if (!statuses.includes(quote.status) || request.state === 'accepted' || (k !== CLOSING_NO && request.state === 'declined')) return refused('quote_closed');
    if (k === CLOSING_NO && (await hasOutcome(ports.db, quote))) return refused('answered');
    const { email } = await readContact(ports.db, quote.rfq_id);
    if (!isMailAddress(email)) return refused('no_recipient');
    if (k === CLOSING_NO && (await questionRecently(ports.db, email, ports.clock.now()))) return refused('other_question_today');
    const rfq = (await ports.db.select<{ rfq_number: string | null }>('rfqs', { columns: 'rfq_number', filters: [['id', 'eq', quote.rfq_id]], limit: 1 }))[0];
    const ref: QuoteRef = { rfq_id: quote.rfq_id, rfq_number: rfq?.rfq_number ?? '', version: quote.quote_version, quote_workflow_id: quote.id };
    try {
      const sent = await sendQuoteMail({ env, ports }, ref, k, { subject: draft.subject, body_text: draft.body, idempotency_key });
      if (!sent.ok) return refused(`http_${sent.status}`, sent.retryable);
      await recordQuoteMail({ env, ports }, ref, k, sent.provider_id);
      return { ok: true, ref: sent.provider_id };
    } catch (error) {
      if (isConfigMissing(error)) return refused('config_missing');
      throw error;
    }
  },
};
