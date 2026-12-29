// Sends an approved question mail (draft channel missing_info, roadmap WP 4.3) through the mail provider.
//
// Rules
//   - Everything is checked again at that moment: the switch, the request (still there, not answered with a quote, neither ordered nor declined), the
//     recipient. The approval was for the contact of that moment, so another address since then stops it: the draft
//     holds a hash of the address (meta.recipient), because the masked one on the card can fit two people.
//   - A drawing or file that arrived after the question was written is not asked for: the approval comes back as a card
//     ('files_arrived') and the owner writes what is still open, if anything. The same when only some of the lost files
//     arrived, because the mail names all of them; the draft holds their number (meta.files_asked), not their names.
//   - Subject and text are the approved ones. In the thread only when the draft was made for it (meta.thread); headers
//     In-Reply-To and References as the provider documents them for replies (resend.com/docs, "Reply to emails",
//     read on 24 December 2026).
//   - Answers go to the address a person reads, as with the request confirmation.
//   - The provider refuses a second mail for the same idempotency key (24 hours), so a repeated attempt sends once.

import { readFlag } from '../agents/flags';
import { sha256hex } from '../agents/ids';
import { wasQuoted } from '../business/row-events';
import { factsOfRequest } from '../../../shared/src/business/request-facts';
import { missingPoints, type MissingPoint } from '../../../shared/src/business/missing-info';
import { NOTIFY_FROM } from '../data-plane/rfq-notify';
import { getInboundEmail } from '../db/repos/inbound-emails';
import type { DraftSender, SendResult } from '../drafts/senders';
import { plainMail } from '../mail-out/templates';
import { requestState } from '../outcomes/request-state';
import { storedFiles } from './files';
import { contactOf, recipientProblem, threadHeaders, wroteIt } from './recipient';

export const MISSING_INFO_FLAG = 'agent.missing_info' as const;
export const REPLY_TO = 'info@micronshub.eu';
export const RFQ_COLUMNS = 'id,rfq_number,tenant_id,status,company_name,contact_first_name,contact_last_name,contact_email,customer_id,country,parts_details,inbound_email_id,created_at';

/** The approved address without storing it: SHA-256 over the draft's key and the address. */
export const recipientHash = (dedupeKey: string, email: string): Promise<string> => sha256hex(`${dedupeKey}:${email.trim().toLowerCase()}`);

/** How many files of the visitor never arrived. */
export const lostCount = (points: readonly MissingPoint[]): number => points.find((p) => p.code === 'files')?.files?.length ?? 0;

const no = (code: string, retryable = false): SendResult => ({ ok: false, code, retryable });

export const missingInfoSender: DraftSender = {
  idempotent: true,
  async send({ env, ports, draft, idempotency_key }) {
    const { db } = ports;
    if (draft.subject_type !== 'rfq' || !draft.subject_id || !draft.subject) return no('bad_draft');
    const rfq = (await db.select<Record<string, unknown>>('rfqs', { columns: RFQ_COLUMNS, filters: [['id', 'eq', draft.subject_id]], limit: 1 }))[0];
    if (!rfq) return no('request_gone');
    if (!(await readFlag(env, MISSING_INFO_FLAG, String(rfq.tenant_id ?? '') || undefined)).enabled) return no('switched_off');
    if (await wasQuoted(db, draft.subject_id, rfq)) return no('already_quoted');
    if ((await requestState(db, draft.subject_id)).state !== 'open') return no('request_closed');
    const { email } = await contactOf(db, rfq);
    const problem = recipientProblem(env, email);
    if (problem || !email) return no(problem ?? 'no_recipient');
    if (draft.meta.recipient !== (await recipientHash(draft.dedupe_key, email))) return no('contact_changed');

    const inbound = typeof rfq.inbound_email_id === 'string' ? await getInboundEmail(db, rfq.inbound_email_id) : null;
    const asked = Array.isArray(draft.meta.points) ? draft.meta.points.filter((c) => c === 'files' || c === 'drawing') : [];
    if (asked.length > 0) {
      const open = missingPoints(factsOfRequest(rfq, await storedFiles(db, draft.subject_id, inbound)));
      if (!asked.every((c) => open.some((p) => p.code === c)) || lostCount(open) < Number(draft.meta.files_asked ?? 0)) return no('files_arrived');
    }

    let headers: Record<string, string> | undefined;
    if (draft.meta.thread === true) {
      const thread = wroteIt(inbound, email) ? threadHeaders(inbound) : null;
      if (!thread) return no('thread_gone');
      headers = thread;
    }
    const sent = await ports.mailer.send(plainMail({ from: NOTIFY_FROM, to: [email], reply_to: REPLY_TO, subject: draft.subject, text: draft.body, headers, tags: [{ name: 'agent', value: 'missing_info' }], idempotency_key }));
    return sent.ok ? { ok: true, ref: sent.provider_id } : no(`mail_${sent.status}`, sent.retryable);
  },
};
