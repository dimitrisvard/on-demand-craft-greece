// The non-disclosure agreement a visitor accepts before he sends files (roadmap WP 2.5), server side.
//
//   currentNdaText(env, db, lang)   the approved text in force (flag quote.nda, value.text_id), or null
//   acceptNda(...)                  stores one acceptance: a row in nda_acceptances and one in consents, together
//   deliverNda(...)                 the PDF (R2, nda/<id>.pdf) and the two mails: to the visitor and to the owner
//   deliverPending(...)             the same for acceptances whose mails are still open (10-minute dispatcher)
// The link to the request sent afterwards is written by create_public_rfq (shared/src/data/rpc/public-rfq.ts).
//
// Rules
//   - No approved text, no agreement: with the flag off, without value.text_id, with one in another form
//     than NDA_TEXT_ID_RE or without a row for it, there is no text
//     and nothing can be accepted. The language falls back to English, and consents.text_version names what was shown.
//   - Only the version in force can be accepted. A repeated request (same id, same values) gets the first answer, no new
//     row and no new mail.
//   - Anybody can type any address, so every acceptance is one mail to it, never more (Idempotency-Key 'nda:<id>:...',
//     the PDF is read back from R2 for a second try), and one address gets at most MAX_PER_ADDRESS in 24 hours. The limit
//     is part of the INSERT, so parallel requests cannot pass it.
//   - The mail to the visitor has nothing in it that a visitor typed: no name, no company. Those are only in the PDF
//     and in the mail to the owner, cleaned (business/nda.ts) and escaped.
//   - An acceptance stays valid when a mail fails; the state of both mails is on the row and on the request page. After
//     GIVE_UP_MS (Resend keeps a key for 24 hours) an open mail is 'failed' and the owner gets one message.
//   - Log lines and that message carry ids and codes only.

import { NDA_TEXT_ID_RE, type NdaAcceptBody, type NdaAccepted, type NdaText } from '../../../shared/src/business/nda';
import type { SqlDriver } from '../../../shared/src/data/types';
import { formatLogLine } from '../../../shared/src/http/log';
import { customerLanguage, customerText, greeting, type CustomerKey } from '../../../shared/src/mail/customer-messages.js';
import { readFlag } from '../agents/flags';
import { canonicalNow } from '../data-plane/auth/tokens';
import { DEFAULT_NOTIFY_TO, escapeHtml, NOTIFY_FROM, SITE_ORIGIN } from '../data-plane/rfq-notify';
import type { Db } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { notifyVia } from '../notify/index';
import type { OutboundMail, Ports } from '../ports/index';
import { renderNdaPdf, utcMinute } from './pdf';

export const NDA_FLAG = 'quote.nda' as const;
export const MAX_PER_ADDRESS = 3;
export const GIVE_UP_MS = 23 * 3_600_000;
/** The dispatcher leaves a new acceptance to the request that made it. */
export const RETRY_AFTER_MS = 2 * 60_000;
const DAY_MS = 86_400_000;
const BATCH = 20;

export type MailState = 'pending' | 'sent' | 'unclear' | 'failed';

export type NdaTextRow = {
  id: string;
  text_id: string;
  language: string;
  title: string;
  body: string;
  accept_label: string;
};

export type NdaAcceptanceRow = {
  id: string;
  text_version: string;
  name: string;
  company: string;
  email: string;
  accepted_at: string;
  pdf_key: string | null;
  visitor_mail: MailState;
  owner_mail: MailState;
};

const TEXT_COLUMNS = 'id,text_id,language,title,body,accept_label';
const ROW_COLUMNS = 'id,text_version,name,company,email,accepted_at,pdf_key,visitor_mail,owner_mail';

/** A stored text by its version, also one that is no longer in force. */
export async function ndaTextByVersion(db: Db, version: string): Promise<NdaTextRow | null> {
  return (await db.select<NdaTextRow>('nda_texts', { columns: TEXT_COLUMNS, filters: [['id', 'eq', version]], limit: 1 }))[0] ?? null;
}

export async function currentNdaText(env: OpsEnv, db: Db, lang: unknown): Promise<NdaTextRow | null> {
  const flag = await readFlag(env, NDA_FLAG);
  const textId = flag.enabled && typeof flag.value.text_id === 'string' ? flag.value.text_id.trim() : '';
  if (!NDA_TEXT_ID_RE.test(textId)) return null;
  const language = customerLanguage(lang);
  return (await ndaTextByVersion(db, `${textId}.${language}`)) ?? (language === 'en' ? null : ndaTextByVersion(db, `${textId}.en`));
}

export function publicNdaText(row: NdaTextRow): NdaText {
  return { v: 1, text_version: row.id, language: row.language, title: row.title, body: row.body, accept_label: row.accept_label };
}

export type AcceptResult =
  | { kind: 'accepted'; answer: NdaAccepted; created: boolean }
  | { kind: 'off' }
  /** Another text is in force, or the id was used with other values. */
  | { kind: 'changed' }
  | { kind: 'limited' };

export async function acceptNda(
  d: { env: OpsEnv; db: Db; driver: SqlDriver; now: Date },
  body: NdaAcceptBody,
  country: string | null,
): Promise<AcceptResult> {
  const answer = (row: Pick<NdaAcceptanceRow, 'id' | 'text_version' | 'accepted_at'>): NdaAccepted => ({ v: 1, ok: true, id: row.id, text_version: row.text_version, accepted_at: row.accepted_at });
  const stored = async (): Promise<AcceptResult | null> => {
    const row = (await d.db.select<NdaAcceptanceRow>('nda_acceptances', { columns: ROW_COLUMNS, filters: [['id', 'eq', body.id]], limit: 1 }))[0];
    if (!row) return null;
    const same = row.name === body.name && row.company === body.company && row.email === body.email && row.text_version === body.text_version;
    return same ? { kind: 'accepted', answer: answer(row), created: false } : { kind: 'changed' };
  };

  const text = await currentNdaText(d.env, d.db, body.text_version.slice(-2));
  if (!text) return { kind: 'off' };
  const before = await stored();
  if (before) return before;
  if (text.id !== body.text_version) return { kind: 'changed' };

  const at = canonicalNow(d.now);
  const consentId = crypto.randomUUID();
  const ipCountry = country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null;
  const [inserted] = await d.driver.batch([
    {
      sql: 'INSERT INTO nda_acceptances (id, consent_id, text_version, name, company, email, ip_country, accepted_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? '
        + 'WHERE (SELECT count(*) FROM nda_acceptances WHERE email = ? AND accepted_at > ?) < ? ON CONFLICT (id) DO NOTHING RETURNING id',
      params: [body.id, consentId, text.id, body.name, body.company, body.email, ipCountry, at, body.email, canonicalNow(new Date(d.now.getTime() - DAY_MS)), MAX_PER_ADDRESS],
    },
    {
      // Only together with the row above.
      sql: "INSERT INTO consents (id, email, purpose, granted, source, text_version, ip_country, created_at) SELECT consent_id, email, 'nda', 1, 'quote_form', text_version, ip_country, accepted_at "
        + 'FROM nda_acceptances WHERE id = ? AND consent_id = ?',
      params: [body.id, consentId],
    },
  ]);
  if (inserted.rows.length > 0) return { kind: 'accepted', answer: answer({ id: body.id, text_version: text.id, accepted_at: at }), created: true };
  // The same request at the same moment, or the limit of the address.
  return (await stored()) ?? { kind: 'limited' };
}

// ----- PDF and mails -----

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const attachment = (row: NdaAcceptanceRow, pdf: Uint8Array) => [{ filename: `microns-hub-nda-${row.text_version.replace(/[^a-z0-9]+/g, '-')}.pdf`, content_base64: base64(pdf), content_type: 'application/pdf' }];

/** The mail to the address the visitor typed. Nothing else he typed is in it. */
export function visitorMail(row: NdaAcceptanceRow, pdf: Uint8Array): OutboundMail {
  const lang = customerLanguage(row.text_version.slice(-2));
  const tx = (key: CustomerKey<'nda_accepted'>) => customerText(lang, 'nda_accepted', key, { version: row.text_version, date: utcMinute(new Date(row.accepted_at)) });
  const lines = [greeting(lang, null), '', tx('intro'), tx('attached'), '', tx('next'), '', tx('not_you'), '', customerText(lang, 'common', 'regards'), 'Microns Hub', SITE_ORIGIN];
  return {
    from: NOTIFY_FROM,
    to: [row.email],
    reply_to: DEFAULT_NOTIFY_TO,
    subject: tx('subject'),
    text: lines.join('\n'),
    html: `<div lang="${lang}" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#23282B">${lines.map((l) => (l === '' ? '<br>' : `<div>${escapeHtml(l)}</div>`)).join('')}</div>`,
    headers: { 'Auto-Submitted': 'auto-generated' },
    attachments: attachment(row, pdf),
    idempotency_key: `nda:${row.id}:visitor`,
  };
}

/** The copy for the owner (English). */
export function ownerMail(row: NdaAcceptanceRow, pdf: Uint8Array, to: string[]): OutboundMail {
  const lines = [
    'A visitor accepted the non-disclosure agreement on the quote page.',
    '',
    `Company: ${row.company}`,
    `Name: ${row.name}`,
    `E-mail: ${row.email} (typed in, not checked)`,
    `Text version: ${row.text_version}`,
    `Accepted: ${utcMinute(new Date(row.accepted_at))}`,
    `Reference: ${row.id}`,
    '',
    'The PDF with both parties and the full text is attached. If the visitor sends a request in the same visit, the request page shows the agreement.',
  ];
  return {
    from: NOTIFY_FROM,
    to,
    subject: `NDA accepted: ${row.company}`,
    text: lines.join('\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#23282B">${lines.map((l) => (l === '' ? '<br>' : `<div>${escapeHtml(l)}</div>`)).join('')}</div>`,
    attachments: attachment(row, pdf),
    idempotency_key: `nda:${row.id}:owner`,
  };
}

export const ndaPdfKey = (id: string): string => `nda/${id}.pdf`;

function log(event: string, fields: Record<string, string | number>): void {
  console.log(formatLogLine(LOG_PREFIX, event, fields));
}

type DeliverPorts = Pick<Ports, 'db' | 'blob' | 'mailer' | 'clock' | 'telegram'>;

/** The stored PDF, or a new one that is stored; without the file storage the mails still go out. */
async function pdfOf(ports: DeliverPorts, row: NdaAcceptanceRow): Promise<Uint8Array> {
  if (row.pdf_key) {
    const object = await ports.blob.get(row.pdf_key);
    if (object) return new Uint8Array(await new Response(object.body).arrayBuffer());
  }
  const text = await ndaTextByVersion(ports.db, row.text_version);
  if (!text) throw new Error('nda text missing');
  const pdf = await renderNdaPdf({ ...text, ...row, accepted_at: new Date(row.accepted_at) });
  const key = ndaPdfKey(row.id);
  try {
    await ports.blob.put(key, pdf.bytes.slice().buffer, { contentType: 'application/pdf', sha256: pdf.sha256 });
    await ports.db.update('nda_acceptances', { pdf_key: key, pdf_sha256: pdf.sha256 }, { filters: [['id', 'eq', row.id]] });
  } catch {
    log('nda pdf not stored', { id: row.id });
  }
  return pdf.bytes;
}

/** Sends what is still open for one acceptance. Never throws. */
export async function deliverNda(env: OpsEnv, ports: DeliverPorts, id: string): Promise<void> {
  try {
    const row = (await ports.db.select<NdaAcceptanceRow>('nda_acceptances', { columns: ROW_COLUMNS, filters: [['id', 'eq', id]], limit: 1 }))[0];
    if (!row || (row.visitor_mail !== 'pending' && row.owner_mail !== 'pending')) return;
    const tooLate = ports.clock.now().getTime() - Date.parse(row.accepted_at) > GIVE_UP_MS;
    let failed = false;
    const send = async (column: 'visitor_mail' | 'owner_mail', mail: () => Promise<OutboundMail>): Promise<void> => {
      if (row[column] !== 'pending') return;
      let state: MailState = 'failed';
      if (!tooLate) {
        try {
          const out = await ports.mailer.send(await mail());
          // 409 that is not worth a new try: the key was used with another content, so an earlier try arrived.
          state = out.ok ? 'sent' : out.retryable ? 'pending' : out.status === 409 ? 'unclear' : 'failed';
          if (!out.ok) log('nda mail failed', { id, mail: column, status: out.status });
        } catch {
          state = 'pending';
          log('nda mail failed', { id, mail: column, status: 'throw' });
        }
      }
      if (state === 'pending') return;
      failed ||= state === 'failed';
      await ports.db.update('nda_acceptances', { [column]: state }, { filters: [['id', 'eq', id], [column, 'eq', 'pending']] });
    };
    let pdf: Promise<Uint8Array> | undefined;
    const bytes = (): Promise<Uint8Array> => (pdf ??= pdfOf(ports, row));
    const to = ((env as { RFQ_NOTIFY_TO?: string }).RFQ_NOTIFY_TO || DEFAULT_NOTIFY_TO).split(',').map((s) => s.trim()).filter(Boolean);
    await send('visitor_mail', async () => visitorMail(row, await bytes()));
    await send('owner_mail', async () => ownerMail(row, await bytes(), to));
    if (failed) {
      await notifyVia(env, ports, {
        type: 'service_problem',
        content: { text: `A mail with an accepted non-disclosure agreement could not be sent. The acceptance is stored; reference ${id}.` },
        subject: { type: 'nda', id },
        key: `nda_mail:${id}`,
      });
    }
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'nda delivery failed', { id, error: error instanceof Error ? error.name : 'unknown' }));
  }
}

/** Acceptances with an open mail, oldest first; returns how many were tried. */
export async function deliverPending(env: OpsEnv, ports: DeliverPorts, now: Date): Promise<number> {
  const open = await Promise.all((['visitor_mail', 'owner_mail'] as const).map((column) => ports.db.select<{ id: string; accepted_at: string }>('nda_acceptances', {
    columns: 'id,accepted_at',
    filters: [[column, 'eq', 'pending'], ['accepted_at', 'lt', canonicalNow(new Date(now.getTime() - RETRY_AFTER_MS))]],
    order: [{ column: 'accepted_at', ascending: true }],
    limit: BATCH,
  })));
  const ids = [...new Set(open.flat().map((row) => row.id))];
  for (const id of ids) await deliverNda(env, ports, id);
  return ids.length;
}

