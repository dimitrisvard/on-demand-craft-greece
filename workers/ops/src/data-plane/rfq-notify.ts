// New-request notifications (docs/rebuild/PLAN.md Phase 1, item 2). When the quote form's create_public_rfq succeeds,
// the data plane sends them through ctx.waitUntil, so the browser never sends or waits for these mails. A request with
// files waits until they are stored, or until it is clear that some never arrive (rfq-notify-wait.ts, which decides when
// notifyNewRfq() runs).
//
//   admin     one mail to RFQ_NOTIFY_TO (comma list; default info@micronshub.eu) with the request, its parts and one link
//             per file, and one plain Telegram message when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID
//             are set, through notify() (src/notify/index.ts)
//   customer  one confirmation to the request's contact e-mail: number, parts, files and what happens next, in the
//             page language the form sent (p_payload.language; shared/src/mail/customer-messages.js, English
//             fallback). The admin alert and Telegram stay in English.
//
// Files: with the hint `uploads` all three say what really arrived and name what did not; the customer is asked to send
// that as a reply. Without it (a reorder, whose files are copied afterwards; no queue to wait with) they list the names
// the visitor attached and claim nothing about them.
//
// A request from the quote tool for AI assistants (hint `assistant`, roadmap WP 9.2) sends nothing to the contact address:
// a stranger typed it, so a confirmation would let anybody make us write to anybody. The admin mail says so, and Telegram
// has only the first requests of a day and those whose admin mail failed.
//
// The business event rfq_received and the attribution row are not written here: the RPC that wrote the request reports
// both (shared/src/data/rpc/public-rfq.ts reportNewRfq), for the form, e-mail and every later channel alike.
//
// Rules
//   - Every mail carries an Idempotency-Key 'rfq-created:<id>:<recipient kind>', so a retry never sends twice.
//   - A failure never reaches the visitor: it is logged with the RFQ id and the provider status only (no address,
//     no name, no body), and the admin Telegram message says when the customer confirmation could not be sent.
//   - 409 for a key that was used with another text means that the first mail went out: sent.
//   - A request of the page "Part no longer available?" (roadmap WP 10.7) is urgent: its messages say so first, with the
//     answer to the safety question, and Telegram counts it as urgent_request. A reorder of such a part (WP 8.1) has no
//     answer of its own: the same, with "Not answered".
//   - The texts are built from the stored row; values are HTML-escaped in the HTML part.

import type { SqlDriver } from '../../../shared/src/data/types';
import { formatLogLine } from '../../../shared/src/http/log';
import { materialOfValues, onceEach } from '../../../shared/src/business/part-text';
import { QUALITY_DOC_NAMES, qualityDocsOf, type QualityDoc } from '../../../shared/src/business/quality-docs';
import { answerLines, hasReplacementPart, needsPerson, PERSON_LABEL, RIGHTS_LINE, URGENT_LABEL } from '../../../shared/src/business/replacement-part';
import { targetPriceText, type TargetPrice } from '../../../shared/src/business/target-price';
import { QUOTE_MARKETING_VERSION } from '../../../shared/src/business/consent';
import { readFlag } from '../agents/flags';
import { recordConsent } from '../business/records';
import type { Db } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { createAccessLink } from './auth/access-link';
import { notify, type NotifyChannel, type NotifyOutcome } from '../notify/index';
import type { MailerPort } from '../ports/index';
import { customerLanguage, customerText, greeting, type CustomerKey, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';

export const DEFAULT_NOTIFY_TO = 'info@micronshub.eu';
export const NOTIFY_FROM = 'Microns Hub <info@micronshub.eu>';
export const TELEGRAM_API = 'https://api.telegram.org';
export const SITE_ORIGIN = 'https://www.micronshub.eu';

export interface NotifyEnv {
  RFQ_NOTIFY_TO?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_API_BASE?: string;
  /** The flag mirror (agent.daily_digest: quiet hours; quote.no_account: the portal link). */
  FLAGS?: KVNamespace;
  SITE_ORIGIN?: string;
}

export interface NotifyDeps {
  env: NotifyEnv;
  driver: SqlDriver;
  mailer: MailerPort;
  /** The log of notify(); without it a failed Telegram message is only in the log line. */
  db?: Db;
  fetch?: typeof fetch;
}

/** A row of rfq_files. */
export interface StoredFile { id: string; name: string; part_id: string | null }

/** Extra facts from the request body that the row does not keep (file names, page language). */
export interface SubmitHints {
  files?: string[];
  /** The upload is over: the files that are stored, and the names of attached files that never arrived. */
  uploads?: { stored: StoredFile[]; missing: string[] };
  /** A second try of the mails: the Telegram message went out with the first one. */
  told?: boolean;
  language?: string;
  /** Sent without signing in: the confirmation may carry the portal link. */
  anonymous?: boolean;
  /** The visitor ticked the news box. */
  marketing?: boolean;
  contactEmail?: string;
  /** Made with "Reorder" in the customer area (roadmap WP 8.1): the number of the earlier order. */
  reorder_of?: string;
  /** Sent by the quote tool for AI assistants. telegram: announce this one there; last: the last one of the day that is. */
  assistant?: { telegram: boolean; last: boolean };
}

export interface RfqForMail {
  id: string;
  rfq_number: string;
  company_name: string;
  contact_first_name: string | null;
  contact_last_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  country: string | null;
  delivery_speed: string | null;
  description: string | null;
  parts: Array<{ id?: string; name: string; quantity: number | null; process: string | null; material: string | null; files: string[];
    /** Process and material in the words of the page the customer sent it from (original_values.shown). */
    shown?: { language: string | null; process: string | null; material: string | null } }>;
  /** Text version of the non-disclosure agreement accepted in the same visit (roadmap WP 2.5). */
  nda_version?: string | null;
  /** Quality documents asked for on the form (roadmap WP 4.5). */
  quality_docs?: QualityDoc[];
  /** Answers of the page "Part no longer available?" (roadmap WP 10.7); comments = machine and note of the visitor. */
  replacement?: { safety: string; urgency: string | null; can_post: boolean | null; comments: string | null } | null;
  /** The price the customer hopes for (roadmap WP 9.4): the two messages to staff only, never the customer's mail. */
  target_price?: TargetPrice | null;
}

export interface NotifyResult {
  admin: 'sent' | 'failed' | 'skipped';
  customer: 'sent' | 'failed' | 'skipped';
  /** The outcome of notify(); 'skipped' when Telegram is not set up. */
  telegram: NotifyOutcome | 'skipped';
  /** A mail failed for a reason that passes (provider busy, no answer): a second try with the same keys can help. */
  retry?: boolean;
}

function log(event: string, fields: Record<string, string | number>): void {
  console.log(formatLogLine(LOG_PREFIX, event, fields));
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** The parts of a stored parts_details value, in the shape the mails list them. */
export function partsOf(raw: unknown): RfqForMail['parts'] {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value.map((p, i) => {
    const part = p && typeof p === 'object' ? (p as Record<string, unknown>) : {};
    const ov = part.original_values && typeof part.original_values === 'object' ? (part.original_values as Record<string, unknown>) : {};
    const shown = ov.shown && typeof ov.shown === 'object' ? (ov.shown as Record<string, unknown>) : {};
    const files = Array.isArray(ov.files) ? ov.files.filter((f): f is string => typeof f === 'string') : [];
    // Number(null) and Number('') are 0: a quantity nobody gave must stay unknown.
    const qty = part.quantity === null || part.quantity === undefined || part.quantity === '' ? NaN : Number(part.quantity);
    return {
      ...(typeof part.id === 'string' ? { id: part.id } : {}),
      name: str(part.product_name) ?? str(part.name) ?? `Part ${i + 1}`,
      quantity: Number.isFinite(qty) ? qty : null,
      process: str(ov.processLabel) ?? str(ov.process),
      material: materialOfValues(ov),
      shown: { language: str(shown.language), process: str(shown.process), material: str(shown.material) },
      files,
    };
  });
}

/** The stored list of quality documents. */
function docsOf(raw: unknown): QualityDoc[] {
  try {
    return qualityDocsOf(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    return [];
  }
}

const docNames = (r: RfqForMail): string => (r.quality_docs ?? []).map((k) => QUALITY_DOC_NAMES[k]).join(', ');

/** The stored answers with the free text of the one part; a request with such a part but no answers says so ('' = not
 *  answered); null for every other request. */
function replacementOf(answers: unknown, parts: unknown): RfqForMail['replacement'] {
  if (typeof answers !== 'string' && !hasReplacementPart(parts)) return null;
  const a = (typeof answers === 'string' ? JSON.parse(answers) : { safety: '', urgency: null, can_post: null }) as { safety: string; urgency: string | null; can_post: number | null };
  let comments: string | null = null;
  try {
    comments = str((typeof parts === 'string' ? JSON.parse(parts) : parts)?.[0]?.original_values?.comments);
  } catch {
    // the answers are enough
  }
  return { safety: a.safety, urgency: a.urgency, can_post: a.can_post === null ? null : a.can_post === 1, comments };
}

/** What staff read first about a replacement part. */
function replacementLines(r: RfqForMail): string[] {
  const p = r.replacement;
  if (!p) return [];
  return [URGENT_LABEL, ...(needsPerson(p.safety) ? [PERSON_LABEL] : []), ...answerLines(p).map(([k, v]) => `${k}${k.endsWith('?') ? '' : ':'} ${v}`), RIGHTS_LINE];
}

export async function loadRfq(driver: SqlDriver, id: string): Promise<RfqForMail | null> {
  const r = await driver.all({
    sql: 'SELECT "id", "rfq_number", "company_name", "contact_first_name", "contact_last_name", "contact_email", "contact_phone", '
      + '"country", "delivery_speed", "description", "parts_details", '
      + '(SELECT a."text_version" FROM "nda_requests" n JOIN "nda_acceptances" a ON a."id" = n."acceptance_id" WHERE n."rfq_id" = "rfqs"."id") AS "nda_version", "quality_docs", '
      + '(SELECT json_object(\'safety\', p."safety", \'urgency\', p."urgency", \'can_post\', p."can_post") FROM "replacement_requests" p WHERE p."rfq_id" = "rfqs"."id") AS "replacement", '
      + '(SELECT json_object(\'amount\', t."amount", \'basis\', t."basis") FROM "rfq_target_prices" t WHERE t."rfq_id" = "rfqs"."id") AS "target_price" '
      + 'FROM "rfqs" WHERE "id" = ?',
    params: [id],
  });
  const row = r.rows[0];
  if (!row) return null;
  return {
    id: String(row.id),
    rfq_number: String(row.rfq_number ?? ''),
    company_name: String(row.company_name ?? ''),
    contact_first_name: str(row.contact_first_name),
    contact_last_name: str(row.contact_last_name),
    contact_email: str(row.contact_email),
    contact_phone: str(row.contact_phone),
    country: str(row.country),
    delivery_speed: str(row.delivery_speed),
    description: str(row.description),
    parts: partsOf(row.parts_details),
    nda_version: str(row.nda_version),
    quality_docs: docsOf(row.quality_docs),
    replacement: replacementOf(row.replacement, row.parts_details),
    target_price: typeof row.target_price === 'string' ? (JSON.parse(row.target_price) as TargetPrice) : null,
  };
}

/** Tells staff that a request is a reorder; '' for every other request. */
const reorderLine = (hints: SubmitHints): string => (hints.reorder_of ? `Reorder of ${hints.reorder_of}: please quote fast.` : '');

const SPEED_LABEL: Record<string, string> = { standard: 'Standard', express: 'Express', urgent: 'Urgent' };

function contactName(r: RfqForMail): string {
  return [r.contact_first_name, r.contact_last_name].filter(Boolean).join(' ') || 'not given';
}

/** The files of a part a mail may list: those that arrived, or all attached ones while nothing is known. */
function filesOf(p: RfqForMail['parts'][number], hints: SubmitHints): string[] {
  const up = hints.uploads;
  // Two parts may name different files alike: then the row says which of them arrived.
  return up ? p.files.filter((f) => !up.missing.includes(f) || up.stored.some((s) => s.name === f && s.part_id === p.id)) : p.files;
}

/** The part lines of the mails; `lang` set = the customer's language, unset = the English staff wording. */
function partLines(r: RfqForMail, hints: SubmitHints, lang?: CustomerLanguage): string[] {
  const qtyText = (q: number) => (lang ? customerText(lang, 'rfq_received', 'quantity', { qty: q }) : `qty ${q}`);
  const filesText = (f: string[]) => (lang ? customerText(lang, 'rfq_received', 'files', { files: f.join(', ') }) : `files: ${f.join(', ')}`);
  const filesLine = (f: string[]) => (lang ? customerText(lang, 'rfq_received', 'files_line', { files: f.join(', ') }) : `Files: ${f.join(', ')}`);
  const lines = r.parts.map((p, i) => {
    const said = (k: 'process' | 'material'): string | null => (lang && p.shown?.language === lang ? p.shown[k] : null) ?? p[k];
    const bits = onceEach([said('process'), said('material'), p.quantity !== null ? qtyText(p.quantity) : null]).join(', ');
    const own = filesOf(p, hints);
    const files = own.length ? ` (${filesText(own)})` : '';
    return `${i + 1}. ${p.name}${bits ? ` - ${bits}` : ''}${files}`;
  });
  const listed = new Set(r.parts.flatMap((p) => p.files));
  const extra = [...new Set(hints.uploads ? hints.uploads.stored.map((f) => f.name) : hints.files ?? [])].filter((f) => !listed.has(f));
  if (extra.length) lines.push(filesLine(extra));
  return lines;
}

/** Every stored file (every attached one while nothing is known) with a link that opens it in the dashboard, behind the
 *  sign-in. The address names the request and the file only, by its name or, when two files have the same one, by its id
 *  (src/pages/RfqDetails.tsx); it is no download link and opens nothing without a staff session. */
function fileLinks(r: RfqForMail, hints: SubmitHints): Array<{ name: string; url: string }> {
  const link = (name: string, key = name) => ({ name, url: `${SITE_ORIGIN}/dashboard/requests/${r.id}?file=${encodeURIComponent(key)}` });
  if (!hints.uploads) return [...new Set([...r.parts.flatMap((p) => p.files), ...(hints.files ?? [])])].map((name) => link(name));
  const { stored } = hints.uploads;
  return stored.map((f) => {
    if (stored.filter((x) => x.name === f.name).length === 1) return link(f.name);
    const part = r.parts.find((p) => p.id !== undefined && p.id === f.part_id);
    return { ...link(f.name, f.id), name: part ? `${f.name} (${part.name})` : f.name };
  });
}

/** Staff read which attached files never arrived; '' when none is known to be missing. */
const missingLine = (hints: SubmitHints): string => (hints.uploads?.missing.length ? `Files that did not arrive: ${hints.uploads.missing.join(', ')}` : '');

const ASSISTANT_LINE = 'Sent through an AI assistant. The address is not proven and got no confirmation: read the request before you answer.';

export function adminMail(r: RfqForMail, hints: SubmitHints, to: string[]): Parameters<MailerPort['send']>[0] {
  const link = `${SITE_ORIGIN}/dashboard/rfq/${r.id}`;
  const files = fileLinks(r, hints);
  const lines = [
    `New quote request ${r.rfq_number}`,
    ...(hints.reorder_of ? [reorderLine(hints)] : []),
    '',
    ...(r.replacement ? [...replacementLines(r), ''] : []),
    `Company: ${r.company_name}`,
    `Contact: ${contactName(r)}`,
    `E-mail: ${r.contact_email ?? 'not given'}`,
    `Phone: ${r.contact_phone ?? 'not given'}`,
    `Country: ${r.country ?? 'not given'}`,
    `Lead time: ${r.delivery_speed ? SPEED_LABEL[r.delivery_speed] ?? r.delivery_speed : 'not chosen'}`,
    `Language: ${hints.language ?? 'unknown'}`,
    ...(hints.assistant ? [ASSISTANT_LINE] : []),
    ...(r.nda_version ? [`Non-disclosure agreement accepted before the upload: ${r.nda_version}`] : []),
    ...(r.quality_docs?.length ? [`Quality documents asked for: ${docNames(r)}`] : []),
    ...(r.target_price ? [`Target price named by the customer (not our price): ${targetPriceText(r.target_price)}`] : []),
    '',
    'Parts:',
    ...partLines(r, hints),
    ...(missingLine(hints) ? ['', `${missingLine(hints)}.${r.contact_email ? ' The confirmation asks the customer to send them as a reply.' : ''} A file that arrives later is on the request page.`] : []),
    ...(r.replacement?.comments ? ['', 'From the visitor:', ...r.replacement.comments.split('\n')] : []),
    ...(r.description ? ['', 'Notes:', r.description] : []),
    '',
    `Open in the dashboard: ${link}`,
  ];
  const text = [...lines, ...(files.length ? ['', 'Files (sign in to open them):', ...files.map((f) => `${f.name}: ${f.url}`)] : [])].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#23282B">`
    + lines.map((l) => (l === '' ? '<br>' : `<div>${escapeHtml(l)}</div>`)).join('')
    + `<p><a href="${escapeHtml(link)}" style="color:#007C7C">Open ${escapeHtml(r.rfq_number)} in the dashboard</a></p>`
    + (files.length ? `<p style="margin-bottom:4px">Files (sign in to open them):</p><ul style="margin-top:0">${files.map((f) => `<li><a href="${escapeHtml(f.url)}" style="color:#007C7C">${escapeHtml(f.name)}</a></li>`).join('')}</ul>` : '')
    + '</div>';
  return {
    from: NOTIFY_FROM,
    to,
    reply_to: r.contact_email ?? undefined,
    subject: `${r.replacement ? 'URGENT: replacement part' : hints.reorder_of ? 'Reorder: new quote request' : 'New quote request'} ${r.rfq_number} - ${r.company_name}`,
    text,
    html,
    idempotency_key: `rfq-created:${r.id}:admin`,
  };
}

export function portalButton(url: string, label: string): string {
  return `<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;background:#007C7C;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold">${escapeHtml(label)}</a></p>`;
}

/** The confirmation; `portalUrl` (roadmap WP 2.1) adds the link that opens the request in the customer portal. */
export function customerMail(r: RfqForMail, hints: SubmitHints, portalUrl?: string): Parameters<MailerPort['send']>[0] | null {
  if (!r.contact_email) return null;
  const lang = customerLanguage(hints.language);
  const tx = (key: CustomerKey<'rfq_received'>) => customerText(lang, 'rfq_received', key, { number: r.rfq_number });
  const name = [r.contact_first_name, r.contact_last_name].filter(Boolean).join(' ');
  const missing = hints.uploads?.missing ?? [];
  const lines = [
    greeting(lang, name),
    '',
    tx('thanks'),
    '',
    tx('sent_heading'),
    ...partLines(r, hints, lang),
    ...(missing.length ? ['', customerText(lang, 'rfq_received', 'files_missing', { files: missing.join(', ') })] : []),
    '',
    tx('next_heading'),
    // No response-time or staffing promise until the owner confirms one (docs/rebuild/FACTS.md F-13).
    tx('step1'),
    tx('step2'),
    tx('step3'),
    '',
    ...(portalUrl ? [tx('portal'), portalUrl, ''] : []),
    tx('add'),
    '',
    customerText(lang, 'common', 'regards'),
    'Microns Hub',
    SITE_ORIGIN,
  ];
  const text = lines.join('\n');
  const html = `<div lang="${lang}" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#23282B">`
    + lines.map((l) => (l === '' ? '<br>' : l === portalUrl ? portalButton(l, tx('portal_button')) : `<div>${escapeHtml(l)}</div>`)).join('') + '</div>';
  return {
    from: NOTIFY_FROM,
    to: [r.contact_email],
    reply_to: 'info@micronshub.eu',
    subject: tx('subject'),
    text,
    html,
    idempotency_key: `rfq-created:${r.id}:customer`,
  };
}

/** Telegram with this module's own request: the data plane holds no agent ports. */
function telegramOf(deps: NotifyDeps): NotifyChannel {
  return {
    name: 'telegram',
    async send(content) {
      const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = deps.env;
      if (!token || !chat) return { ok: false, error: 'not_configured' };
      if (!('text' in content)) return { ok: false, error: 'unsupported' };
      const base = (deps.env.TELEGRAM_API_BASE || TELEGRAM_API).replace(/\/+$/, '');
      const fetchImpl = deps.fetch ?? ((i: RequestInfo | URL, init?: RequestInit) => fetch(i, init));
      try {
        const res = await fetchImpl(`${base}/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chat, text: content.text.slice(0, 4000), disable_web_page_preview: true }),
        });
        await res.body?.cancel().catch(() => {});
        return res.ok ? { ok: true, message_id: null } : { ok: false, error: `http_${res.status}` };
      } catch {
        return { ok: false, error: 'network' };
      }
    },
  };
}

async function sendTelegram(deps: NotifyDeps, rfqId: string, text: string, urgent = false): Promise<NotifyResult['telegram']> {
  if (!deps.env.TELEGRAM_BOT_TOKEN || !deps.env.TELEGRAM_CHAT_ID) return 'skipped';
  const env = deps.env as Parameters<typeof notify>[0]['env'];
  const sent = await notify({ env, db: deps.db ?? null, channel: telegramOf(deps) }, { type: urgent ? 'urgent_request' : 'rfq_received', content: { text }, subject: { type: 'rfq', id: rfqId }, key: `rfq_received:${rfqId}` });
  return sent.outcome;
}

/** Sends the admin alert, the customer confirmation and the Telegram message for one new RFQ. Never throws. */
export async function notifyNewRfq(deps: NotifyDeps, rfqId: string, hints: SubmitHints = {}): Promise<NotifyResult> {
  const result: NotifyResult = { admin: 'skipped', customer: 'skipped', telegram: 'skipped' };
  let r: RfqForMail | null;
  try {
    r = await loadRfq(deps.driver, rfqId);
  } catch {
    log('rfq notify failed', { rfq_id: rfqId, step: 'load' });
    return result;
  }
  if (!r) {
    log('rfq notify failed', { rfq_id: rfqId, step: 'missing' });
    return result;
  }
  const to = (deps.env.RFQ_NOTIFY_TO || DEFAULT_NOTIFY_TO).split(',').map((s) => s.trim()).filter(Boolean);

  const send = async (kind: 'admin' | 'customer', mail: Parameters<MailerPort['send']>[0] | null): Promise<'sent' | 'failed' | 'skipped'> => {
    if (!mail) return 'skipped';
    try {
      const out = await deps.mailer.send(mail);
      if (out.ok || (out.status === 409 && !out.retryable)) return 'sent';
      log('rfq notify failed', { rfq_id: rfqId, step: kind, status: out.status });
      if (out.retryable) result.retry = true;
      return 'failed';
    } catch {
      log('rfq notify failed', { rfq_id: rfqId, step: kind, status: 'throw' });
      return 'failed';
    }
  };

  result.admin = await send('admin', adminMail(r, hints, to));
  // Null while quote.no_account is off, and for an address that must sign in with a password (auth/access-link.ts).
  const link = hints.anonymous && !hints.assistant && r.contact_email
    ? await createAccessLink({ env: deps.env, driver: deps.driver }, { email: r.contact_email, purpose: 'portal', subject: { type: 'rfq', id: r.id }, language: hints.language })
    : null;
  result.customer = hints.assistant ? 'skipped' : await send('customer', customerMail(r, hints, link?.url));

  const fileCount = hints.uploads ? hints.uploads.stored.length : r.parts.reduce((n, p) => n + p.files.length, 0) || (hints.files?.length ?? 0);
  const atFirst = result.retry ? ' at the first try' : '';
  const tg = [
    r.replacement ? `URGENT: replacement part, request ${r.rfq_number}` : `New quote request ${r.rfq_number}`,
    hints.reorder_of ? reorderLine(hints) : null,
    ...replacementLines(r).slice(1),
    `${r.company_name}${r.country ? ` (${r.country})` : ''}`,
    `${r.parts.length} part(s), ${fileCount} file(s)`,
    missingLine(hints) || null,
    r.delivery_speed ? `Lead time: ${SPEED_LABEL[r.delivery_speed] ?? r.delivery_speed}` : null,
    r.quality_docs?.length ? `Quality documents: ${docNames(r)}` : null,
    r.target_price ? `Customer's target price: ${targetPriceText(r.target_price)}` : null,
    hints.assistant ? 'Sent through an AI assistant; the address is not proven and got no confirmation.' : null,
    hints.assistant?.last ? 'Further requests of this kind today come by e-mail only.' : null,
    result.admin === 'failed' ? `Admin e-mail could not be sent${atFirst}.` : null,
    result.customer === 'failed' ? `Customer confirmation could not be sent${atFirst}.` : null,
    `${SITE_ORIGIN}/dashboard/rfq/${r.id}`,
  ].filter(Boolean).join('\n');
  if (!hints.told && (!hints.assistant || hints.assistant.telegram || result.admin === 'failed')) result.telegram = await sendTelegram(deps, r.id, tg, Boolean(r.replacement));
  log('rfq notify', { rfq_id: rfqId, admin: result.admin, customer: result.customer, telegram: result.telegram });
  return result;
}

/** The RFQ id in a create_public_rfq answer ([{id, rfq_number, customer_id}]), or null. */
export function rfqIdOfAnswer(body: unknown): string | null {
  const row = Array.isArray(body) ? body[0] : body;
  const id = row && typeof row === 'object' ? (row as Record<string, unknown>).id : null;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/** File names and language the form sent with the request (p_payload.parts[].original_values.files, p_payload.language). */
export function hintsOfRequest(body: unknown): SubmitHints {
  const payload = body && typeof body === 'object' ? (body as Record<string, unknown>).p_payload : null;
  if (!payload || typeof payload !== 'object') return {};
  const p = payload as Record<string, unknown>;
  const language = typeof p.language === 'string' && /^[a-z]{2}$/.test(p.language) ? p.language : undefined;
  const contactEmail = typeof p.contact_email === 'string' ? p.contact_email : undefined;
  return { language, ...(p.marketing_opt_in === true ? { marketing: true, contactEmail } : {}) };
}

/**
 * Stores the ticked news box as a consent (roadmap WP 2.1), only while the box is shown: quote.no_account is on and its
 * value has marketing_box. The address is not proven by the form; a newsletter must ask it to confirm first.
 */
export async function recordQuoteConsent(env: NotifyEnv, db: Db, hints: SubmitHints, country: string | null): Promise<void> {
  const flag = await readFlag(env as OpsEnv, 'quote.no_account');
  if (!flag.enabled || flag.value.marketing_box !== true) return;
  await recordConsent(db, {
    email: hints.contactEmail ?? '', purpose: 'marketing_email', granted: true, source: 'quote_form',
    text_version: `${QUOTE_MARKETING_VERSION}.${customerLanguage(hints.language)}`, ip_country: country,
  });
}
