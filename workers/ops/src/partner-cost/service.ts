// "Ask partner for cost" (roadmap WP 4.1): the staff actions behind POST /api/agent/partner-cost, the one reminder after
// 24 hours, and the answer of a partner.
//
// Rules
//   - Nothing goes to a partner without a person: ask() is the button "Send" of the dialog, which showed the mail, the
//     reminder and every text and file of the page. The reminder goes only when staff left it ticked there.
//   - A text in which customerDataIn() finds the customer's name, an address or a phone number is refused with the line it
//     is in. It does not find every spelling: staff read the texts before they send. Files go only after staff confirmed
//     that they looked at them.
//   - A partner who is set inactive or deleted gets no mail and no reminder, and his links are closed.
//   - The same answer sent twice (a double tap) is stored and told once.
//   - One mail per request: the row comes first, the mail carries an Idempotency-Key of the row, and an id that exists
//     already is sent as it was stored, whatever the second call says.
//   - Flag quote.partner_cost_link off: no mail, no reminder, links closed. The sample page works all the same.
//   - Log lines hold ids and counts, never an address, a link or a price.

import { formatLogLine } from '../../../shared/src/http/log';
import {
  customerDataIn,
  LIMITS,
  PARTNER_COST_FLAG,
  PARTNER_LANGUAGES,
  PARTNER_LINK_DAYS,
  REMIND_AFTER_HOURS,
  type OfferFile,
  type PartnerAnswer,
  type PartnerAskBody,
  type PartnerContent,
  type PartnerCostDone,
  type PartnerCostState,
  type PartnerRequestView,
} from '../../../shared/src/business/partner-cost';
import { confirmedDocs, QUALITY_DOCS_FLAG, requestedDocs, type QualityDoc } from '../../../shared/src/business/quality-docs';
import { need } from '../agents/config';
import { readFlag } from '../agents/flags';
import { claimReminder, dueReminders, getPartnerCost, insertPartnerCost, partnerCostsOf, patchPartnerCost, REQUESTS_MAX, type PartnerCostRow } from '../db/repos/partner-costs';
import { activePartners, getPartner, partnerAddress, suggestPartner } from '../db/repos/partners';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { plainMail } from '../mail-out/templates';
import { refreshOfferOfRfq } from '../marketplace/offer';
import { notifyVia } from '../notify/index';
import type { Ports } from '../ports/index';
import { partnerFiles, readOffer, readOfferRfq, type StoredOffer } from './offer';
import { attachToOpenQuote } from './quote';
import { countryLanguage, dayText, linkExpiry, mailTexts } from './texts';
import { partnerUrl } from './token';

const REMINDERS_PER_TICK = 20;

export type AskResult = { ok: true; done: PartnerCostDone } | { ok: false; error: 'not_found' | 'flag_off' | 'bad_request' } | { ok: false; error: 'needs_first'; needs: string[] };

export async function linkEnabled(env: OpsEnv, tenantId?: string): Promise<boolean> {
  return (await readFlag(env, PARTNER_COST_FLAG, tenantId)).enabled;
}

/** The quality documents a partner may be asked for: those the owner confirmed, none while the flag is off. */
async function suppliedDocs(env: OpsEnv, tenantId: string): Promise<QualityDoc[]> {
  const flag = await readFlag(env, QUALITY_DOCS_FLAG, tenantId);
  return flag.enabled ? confirmedDocs(flag.value) : [];
}

const publicFile = ({ id, label, path, kind }: StoredOffer): OfferFile => ({ id, label, path, kind });

/** Everything the dialog shows, or null when the request does not exist. */
export async function loadState(env: OpsEnv, ports: Ports, rfqId: string): Promise<PartnerCostState | null> {
  const rfq = await readOfferRfq(ports, rfqId);
  if (!rfq) return null;
  const now = ports.clock.now();
  const [docs, offer, partners, rows, enabled] = await Promise.all([suppliedDocs(env, rfq.tenant_id), readOffer(ports, rfq), activePartners(ports.db), partnerCostsOf(ports.db, rfqId), linkEnabled(env, rfq.tenant_id)]);
  const withAddress = await Promise.all(partners.map(async (p) => ({ id: p.id, name: p.company_name, language: countryLanguage(p.country), has_address: (await partnerAddress(ports.db, p.id)) !== null })));
  const nameOf = async (id: string | null) => (id === null ? null : (partners.find((p) => p.id === id)?.company_name ?? (await getPartner(ports.db, id))?.company_name ?? null));
  const requests: PartnerRequestView[] = [];
  for (const r of rows) {
    requests.push({
      id: r.id,
      partner: await nameOf(r.partner_id),
      status: r.status !== 'answered' && r.status !== 'cancelled' && Date.parse(r.expires_at) < now.getTime() ? 'expired' : r.status,
      language: r.language,
      sent_at: r.sent_at,
      reminded_at: r.reminded_at,
      // Sending the first mail clears last_error, so with reminded_at it is the reminder's.
      reminder_failed: r.reminded_at !== null && r.last_error !== null,
      submitted_at: r.submitted_at,
      expires_at: r.expires_at,
      lines: r.content.lines.map((l) => ({ line_no: l.line_no, name: l.name })),
      answers: r.answers,
    });
  }
  const expires = linkExpiry(now, PARTNER_LINK_DAYS);
  return {
    v: 1,
    ok: true,
    enabled,
    partners: withAddress,
    suggested_partner_id: suggestPartner(partners, { order_partner_id: null, processes: offer.lines.map((l) => l.process) })?.partner.id ?? null,
    lines: offer.lines.map(({ part_id: _part, files, ...l }) => ({ ...l, files: files.map(publicFile) })),
    files: offer.files.map(publicFile),
    ...(docs.length ? { documents: { available: docs, requested: requestedDocs(rfq.quality_docs, docs) } } : {}),
    requests,
    mails: Object.fromEntries(PARTNER_LANGUAGES.map((l) => [l, mailTexts(l, { number: rfq.rfq_number, link: '[link]', date: dayText(l, expires) })])),
  };
}

/** The checked content of a request, or what is wrong with it. */
async function contentOf(env: OpsEnv, ports: Ports, body: PartnerAskBody): Promise<{ tenant_id: string; content: PartnerContent } | { error: 'not_found' | 'bad_request' } | { needs: string[] }> {
  const rfq = await readOfferRfq(ports, body.rfq_id);
  if (!rfq) return { error: 'not_found' };
  const offer = await readOffer(ports, rfq);
  const needs: string[] = [];
  const lines: PartnerContent['lines'] = [];
  for (const asked of [...body.lines].sort((a, b) => a.line_no - b.line_no)) {
    const line = offer.lines.find((l) => l.line_no === asked.line_no);
    const files = asked.files.map((id) => line?.files.find((f) => f.id === id));
    if (!line || files.some((f) => !f)) return { error: 'bad_request' };
    const one = (t: string) => t.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    const texts = { name: one(asked.name), material: one(asked.material), thickness: one(asked.thickness), finish: one(asked.finish), tolerance: one(asked.tolerance), note: asked.note.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim() };
    for (const text of Object.values(texts)) {
      const found = customerDataIn(text, rfq.names);
      if (found) needs.push(found === 'name' ? `Line ${line.line_no}: take the customer's name out of the text.` : `Line ${line.line_no}: take the e-mail address, phone number or web address out of the text.`);
    }
    lines.push({ line_no: line.line_no, part_id: line.part_id, process: line.process, ...texts, quantities: asked.quantities, files: partnerFiles(files as StoredOffer[], `part-${line.line_no}`) });
  }
  const shared = body.files.map((id) => offer.files.find((f) => f.id === id));
  if (shared.some((f) => !f)) return { error: 'bad_request' };
  const documents = body.documents?.length ? requestedDocs(body.documents, await suppliedDocs(env, rfq.tenant_id)) : [];
  if (documents.length !== (body.documents?.length ?? 0)) return { error: 'bad_request' };
  const files = partnerFiles(shared as StoredOffer[], 'all-parts');
  if ((files.length > 0 || lines.some((l) => l.files.length > 0)) && !body.files_checked) needs.push('Look at the files and confirm that they do not show the customer.');
  if (needs.length) return { needs: [...new Set(needs)] };
  return { tenant_id: rfq.tenant_id, content: { v: 1, reference: rfq.rfq_number, lines, files, ...(documents.length ? { documents } : {}) } };
}

/** False once staff set the partner inactive or deleted him. */
export async function partnerActive(ports: Ports, row: PartnerCostRow): Promise<boolean> {
  const partner = row.partner_id ? await getPartner(ports.db, row.partner_id) : null;
  return partner !== null && partner.active !== false;
}

async function mailTo(env: OpsEnv, ports: Ports, row: PartnerCostRow, kind: 'ask' | 'remind'): Promise<{ ok: true } | { ok: false; retryable: boolean; code: string }> {
  need(env, 'AGENT_APPROVAL_SECRET', 'QUOTE_FROM');
  if (!(await partnerActive(ports, row))) return { ok: false, retryable: false, code: 'partner_inactive' };
  const to = row.partner_id ? await partnerAddress(ports.db, row.partner_id) : null;
  if (!to) return { ok: false, retryable: false, code: 'no_address' };
  const m = mailTexts(row.language, { number: row.content.reference, link: await partnerUrl(env, { kind: 'request', id: row.id }), date: dayText(row.language, new Date(row.expires_at)) });
  // No Reply-To of the quote inbox: an answer by mail belongs in our own mailbox, not to a customer's quote.
  const sent = await ports.mailer.send(
    plainMail({ from: env.QUOTE_FROM, to: [to], subject: kind === 'ask' ? m.subject : m.reminder_subject, text: kind === 'ask' ? m.text : m.reminder_text, tags: [{ name: 'agent', value: 'partner_cost' }], idempotency_key: `partner-cost/${row.id}/${kind}` }),
  );
  return sent.ok ? { ok: true } : { ok: false, retryable: sent.retryable, code: `send_${sent.status}` };
}

/** Stores the request and sends its mail (see the rules above). */
export async function ask(env: OpsEnv, ports: Ports, body: PartnerAskBody, uid: string | null): Promise<AskResult> {
  need(env, 'AGENT_APPROVAL_SECRET', 'QUOTE_FROM');
  let row = await getPartnerCost(ports.db, body.id);
  if (row && row.rfq_id !== body.rfq_id) return { ok: false, error: 'bad_request' };
  if (!(await linkEnabled(env, row?.tenant_id))) return { ok: false, error: 'flag_off' };
  if (!row) {
    const checked = await contentOf(env, ports, body);
    if ('error' in checked) return { ok: false, error: checked.error };
    if ('needs' in checked) return { ok: false, error: 'needs_first', needs: checked.needs };
    const partner = await getPartner(ports.db, body.partner_id);
    if (!partner || partner.active === false) return { ok: false, error: 'not_found' };
    if ((await partnerAddress(ports.db, partner.id)) === null) return { ok: false, error: 'needs_first', needs: ['Add an e-mail address to this partner.'] };
    if ((await partnerCostsOf(ports.db, body.rfq_id)).length >= REQUESTS_MAX) return { ok: false, error: 'needs_first', needs: [`This request was sent to partners ${REQUESTS_MAX} times already.`] };
    await insertPartnerCost(ports.db, {
      id: body.id,
      tenant_id: checked.tenant_id,
      rfq_id: body.rfq_id,
      partner_id: partner.id,
      language: body.language,
      content: checked.content,
      remind: body.remind,
      expires_at: linkExpiry(ports.clock.now(), PARTNER_LINK_DAYS).toISOString(),
      created_by: uid,
    });
    row = await getPartnerCost(ports.db, body.id);
    if (!row) throw new Error('partner_cost_requests row neither inserted nor found');
  }
  if (row.status === 'cancelled') return { ok: true, done: { v: 1, ok: true, id: row.id, status: 'cancelled' } };
  if (row.status === 'sent' || row.status === 'answered') return { ok: true, done: { v: 1, ok: true, id: row.id, status: 'sent' } };
  const sent = await mailTo(env, ports, row, 'ask');
  if (!sent.ok) {
    await patchPartnerCost(ports.db, row.id, { status: 'failed', last_error: sent.code }, ['draft', 'failed']);
    console.error(formatLogLine(LOG_PREFIX, 'partner cost mail failed', { id: row.id, code: sent.code }));
    return { ok: true, done: { v: 1, ok: true, id: row.id, status: 'failed' } };
  }
  await patchPartnerCost(ports.db, row.id, { status: 'sent', sent_at: ports.clock.now().toISOString(), last_error: null }, ['draft', 'failed']);
  console.log(formatLogLine(LOG_PREFIX, 'partner cost asked', { id: row.id, lines: row.content.lines.length }));
  return { ok: true, done: { v: 1, ok: true, id: row.id, status: 'sent' } };
}

/** Withdraws a request: its link closes and its costs no longer count for later quotes. */
export async function cancel(ports: Ports, id: string): Promise<PartnerCostDone | null> {
  const row = await getPartnerCost(ports.db, id);
  if (!row) return null;
  await patchPartnerCost(ports.db, id, { status: 'cancelled' }, ['draft', 'failed', 'sent', 'answered']);
  if (row.status === 'answered') await attachToOpenQuote(ports.db, row.rfq_id, ports.clock.now());
  return { v: 1, ok: true, id, status: 'cancelled' };
}

/** The dispatcher job: one reminder per unanswered request. Returns how many went out. */
export async function sendReminders(env: OpsEnv, ports: Ports, now: Date): Promise<number> {
  if (!(await linkEnabled(env))) return 0;
  let sent = 0;
  for (const row of await dueReminders(ports.db, new Date(now.getTime() - REMIND_AFTER_HOURS * 3_600_000), now, REMINDERS_PER_TICK)) {
    // Taken before it is sent, so two ticks never remind twice.
    if (!(await claimReminder(ports.db, row.id, now))) continue;
    let result: Awaited<ReturnType<typeof mailTo>>;
    try {
      result = await mailTo(env, ports, row, 'remind');
    } catch (error) {
      await patchPartnerCost(ports.db, row.id, { reminded_at: null }, ['sent']);
      throw error;
    }
    if (result.ok) {
      sent++;
      continue;
    }
    console.error(formatLogLine(LOG_PREFIX, 'partner cost reminder failed', { id: row.id, code: result.code }));
    await patchPartnerCost(ports.db, row.id, result.retryable ? { reminded_at: null } : { last_error: result.code }, ['sent']);
  }
  return sent;
}

/** True while a partner may open and answer the link. A mail whose answer we lost may still have arrived, so the states
 *  before 'sent' count as open. */
export function isOpen(row: PartnerCostRow, now: Date): boolean {
  return row.status !== 'cancelled' && Date.parse(row.expires_at) >= now.getTime();
}

/** An answer as a text to compare: the database may return the keys in another order. */
const answerKey = (answers: readonly PartnerAnswer[]): string =>
  JSON.stringify(answers.map((a) => [a.line_no, a.part_id, a.cannot_make, a.costs.map((c) => [c.quantity, c.unit_cost]), a.lead_time_days, a.note]));

const holds = (row: PartnerCostRow | null, answers: readonly PartnerAnswer[]): boolean => row?.status === 'answered' && answerKey(row.answers) === answerKey(answers);

/** Stores an answer, tells the owner and fills the open quote draft; false when it could not be stored. An answer that is
 *  stored already changes nothing and tells nobody. */
export async function submit(env: OpsEnv, ports: Ports, row: PartnerCostRow, answers: PartnerAnswer[]): Promise<boolean> {
  if (holds(row, answers)) return true;
  if (row.answer_version >= LIMITS.answers) return false;
  const version = row.answer_version + 1;
  const stored = await patchPartnerCost(ports.db, row.id, { status: 'answered', answers, answer_version: version, submitted_at: ports.clock.now().toISOString() }, ['draft', 'failed', 'sent', 'answered'], row.answer_version);
  // Another post was faster: the same form sent twice is stored, anything else must be looked at again.
  if (!stored) return holds(await getPartnerCost(ports.db, row.id), answers);
  // The answer is safe now; what follows must not make the partner send it again.
  let repriced = false;
  try {
    repriced = (await attachToOpenQuote(ports.db, row.rfq_id, ports.clock.now())) === 'prices';
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'partner cost not added to the quote draft', { id: row.id }));
  }
  try {
    await refreshOfferOfRfq(env, ports, row.rfq_id);
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'partner cost not added to the marketplace card', { id: row.id }));
  }
  let partner = 'A partner';
  try {
    partner = (row.partner_id ? (await getPartner(ports.db, row.partner_id))?.company_name : null) ?? partner;
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'partner name not read', { id: row.id }));
  }
  await notifyVia(env, ports, {
    type: 'partner_cost',
    content: { text: noticeText(env, row, answers, partner, version, repriced) },
    subject: { type: 'rfq', id: row.rfq_id },
    key: `partner_cost:${row.id}:v${version}`,
  });
  return true;
}

const NOTICE_LINES = 10;

function noticeText(env: OpsEnv, row: PartnerCostRow, answers: readonly PartnerAnswer[], partner: string, version: number, repriced: boolean): string {
  const lines = answers.slice(0, NOTICE_LINES).map((a) => {
    const what = a.cannot_make ? 'cannot make it' : `${a.costs.map((c) => `${c.quantity} pcs: EUR ${c.unit_cost}`).join(', ')} each, ${a.lead_time_days} working days`;
    return `${a.line_no}. ${what}${a.note ? ' (with a note)' : ''}`;
  });
  if (answers.length > NOTICE_LINES) lines.push(`and ${answers.length - NOTICE_LINES} more`);
  if (repriced) lines.push('The open quote draft has new prices. Look at them on the Approvals page before you approve.');
  return [`${version > 1 ? 'Changed cost' : 'Cost'} from ${partner} for ${row.content.reference}`, ...lines, `${env.SITE_ORIGIN.replace(/\/+$/, '')}/dashboard/requests/${row.rfq_id}`].join('\n');
}
