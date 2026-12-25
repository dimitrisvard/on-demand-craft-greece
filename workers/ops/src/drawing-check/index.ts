// The free drawing check, server side (roadmap WP 10.1). The site Worker (workers/site/src/api/drawing-check.ts) has
// checked origin, burst limit, Turnstile, size and kind of the file and stores it; this module owns limits, reading,
// result and mail.
//
//   beginCheck(...)   claims one check (rpc drawing_check_begin) and names the place for the file; nothing is stored yet
//   readCheck(...)    the stored file: page limit, one model call, the rules in code, the result
//   mailCheck(...)    the result as a PDF to an address the visitor typed
//   cleanChecks(...)  deletes files, results and mail rows after one day (10-minute dispatcher)
//
// Rules
//   - The model only reads (prompt drawing_check.read, a fixed schema); the judgement is checkResult() in
//     shared/src/business/drawing-check-rules.ts. Only its cleaned result is stored, shown or sent.
//   - The token is random (32 bytes), only its hash is stored. The object name is random as well and has nothing to do
//     with the token. Nothing lists checks.
//   - A file that cannot be read costs nothing: its reservation is released and the file is deleted at once.
//   - A PDF is opened only after safeToOpen() (../pdf/guard.ts): this route is public and shares its memory with sign-in and quotes.
//   - No answer of the provider (timeout): the call may have been billed, so the most it can cost is booked, on top of what
//     earlier calls of the same check cost.
//   - agent_runs keeps counts only, never a value of the drawing. Log lines carry ids and codes only.

import type { CheckError, CheckKind, CheckResult } from '../../../shared/src/business/drawing-check';
import { CHECK_MARKETING_VERSION, CHECK_MAX_PAGES } from '../../../shared/src/business/drawing-check';
import { checkResult, type CheckReading } from '../../../shared/src/business/drawing-check-rules';
import type { CheckRefusal } from '../../../shared/src/data/rpc/drawing-check';
import { formatLogLine } from '../../../shared/src/http/log';
import { customerLanguage, customerText, greeting, type CustomerKey } from '../../../shared/src/mail/customer-messages.js';
import { sha256Hex } from '../../../shared/src/sha256';
import { DEFAULT_TENANT_ID } from '../agents/flags';
import { registerPromptSource } from '../agents/prompts/registry';
import readPrompt from '../agents/prompts/drawing_check/read.v1.md';
import readSchema from '../agents/prompts/drawing_check/read.v1.schema.json';
import { addUsage, closeRun, EMPTY_USAGE, type UsageAcc } from '../agents/runs';
import { hasConsent, recordConsent } from '../business/records';
import { DEFAULT_NOTIFY_TO, escapeHtml, NOTIFY_FROM, SITE_ORIGIN } from '../data-plane/rfq-notify';
import type { Db, Row } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { safeToOpen } from '../pdf/guard';
import { bytesToBase64, trimPdf } from '../pdf/trim';
import type { OutboundMail, Ports } from '../ports/index';
import { MAX_IMAGE_BASE64, readFiles } from '../rfq-suggest/read';
import { renderCheckPdf } from './pdf';
import { pdfTextBytes } from './pdf-text-size';
import { CHECK_AGENT, CHECK_PROMPT, RESERVE_CENTS, TEXT_MAX_BYTES, UNANSWERED_CENTS, type CheckSettings } from './settings';

registerPromptSource(CHECK_PROMPT, readPrompt, readSchema as Record<string, unknown>);

export const FILE_PREFIX = 'drawing-check/';
const CLEAN_ROUNDS = 10;

export type CheckBucket = Pick<R2Bucket, 'get' | 'delete'>;
export type CheckPorts = Pick<Ports, 'db' | 'llm' | 'mailer' | 'clock'>;

type CheckRow = {
  id: string;
  run_id: string;
  kind: CheckKind;
  language: string;
  status: string;
  file_object: string | null;
  reading: CheckResult | null;
  created_at: string;
  expires_at: string;
};
const COLUMNS = 'id,run_id,kind,language,status,file_object,reading,created_at,expires_at';

export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const EXT: Readonly<Record<CheckKind, string>> = { pdf: 'pdf', jpeg: 'jpg', png: 'png', webp: 'webp' };

export async function beginCheck(
  env: OpsEnv,
  db: Db,
  settings: CheckSettings,
  i: { ipKey: string; lang: string; kind: CheckKind; fileSha256: string },
): Promise<{ ok: true; token: string; object: string } | { ok: false; reason: CheckRefusal }> {
  const token = newToken();
  const object = `${FILE_PREFIX}${crypto.randomUUID()}/${crypto.randomUUID()}.${EXT[i.kind]}`;
  const r = await db.rpc<{ ok?: unknown; reason?: CheckRefusal }>('drawing_check_begin', {
    p_token_sha256: await sha256Hex(token), p_file_sha256: i.fileSha256, p_file_object: object, p_kind: i.kind, p_language: i.lang, p_ip_key: i.ipKey,
    p_limits: { ip_day: settings.ip_day, day: settings.day, month_cents: settings.month_cents }, p_reserve_cents: RESERVE_CENTS,
    p_tenant_id: env.AGENT_TENANT_ID || DEFAULT_TENANT_ID,
  });
  if (r?.ok === true) return { ok: true, token, object };
  if (!r?.reason) throw new Error('drawing_check_begin: unexpected answer');
  return { ok: false, reason: r.reason };
}

/** The check of a token while it lives, or null. */
export async function checkByToken(db: Db, token: string, now: Date): Promise<CheckRow | null> {
  const row = (await db.select<CheckRow>('drawing_checks', { columns: COLUMNS, filters: [['token_sha256', 'eq', await sha256Hex(token)]], limit: 1 }))[0];
  return row && Date.parse(row.expires_at) > now.getTime() ? row : null;
}

export type ReadOutcome = { ok: true; result: CheckResult } | { ok: false; error: Extract<CheckError, 'unreadable' | 'encrypted' | 'too_many_pages' | 'unavailable' | 'expired'> };

async function finish(ports: CheckPorts, bucket: CheckBucket, row: CheckRow, o: { check: 'done' | 'refused' | 'failed'; result?: CheckResult; error?: string; output?: Record<string, unknown>; usage: UsageAcc }): Promise<void> {
  // The file first: nobody needs it after a check without a result.
  const gone = o.check !== 'done' && row.file_object !== null && (await bucket.delete(row.file_object).then(() => true, () => false));
  await ports.db.update('drawing_checks', { status: o.check, ...(o.result ? { reading: o.result as unknown as Row } : {}), ...(gone ? { file_object: null } : {}) } as Row, { filters: [['id', 'eq', row.id]] });
  await closeRun(ports.db, row.run_id, { status: o.check === 'done' ? 'succeeded' : o.check === 'refused' ? 'skipped' : 'failed', ...(o.error ? { error: o.error } : {}), ...(o.output ? { output: o.output } : {}) }, o.usage);
}

/** Reads the stored file of a claimed check. `stored` false: the site could not store it, so the claim is given back. */
export async function readCheck(env: OpsEnv, ports: CheckPorts, bucket: CheckBucket, token: string, stored: boolean): Promise<ReadOutcome> {
  const row = await checkByToken(ports.db, token, ports.clock.now());
  if (!row || row.status !== 'running' || row.file_object === null) return { ok: false, error: 'expired' };
  const refuse = async (error: 'unreadable' | 'encrypted' | 'too_many_pages' | 'unavailable'): Promise<ReadOutcome> => {
    await finish(ports, bucket, row, { check: 'refused', error, usage: EMPTY_USAGE });
    return { ok: false, error };
  };
  if (!stored) return refuse('unavailable');
  const object = await bucket.get(row.file_object);
  if (!object) return refuse('unavailable');
  let bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
  let pages = 1;
  if (row.kind === 'pdf') {
    if (!(await safeToOpen(bytes))) return refuse('unreadable');
    const pdf = await trimPdf(bytes, CHECK_MAX_PAGES);
    if (!pdf.ok) return refuse(pdf.reason);
    if (pdf.total_pages > CHECK_MAX_PAGES) return refuse('too_many_pages');
    if ((await pdfTextBytes(pdf.bytes, TEXT_MAX_BYTES).catch(() => Infinity)) > TEXT_MAX_BYTES) return refuse('unreadable');
    bytes = new Uint8Array(pdf.bytes);
    pages = pdf.pages;
  } else if (Math.ceil(bytes.byteLength / 3) * 4 > MAX_IMAGE_BASE64) return refuse('unreadable');

  let r;
  try {
    r = await readFiles<CheckReading>(ports, {
      // The name the visitor gave the file is not sent: the model does not need it.
      files: [{ n: 1, name: `drawing.${EXT[row.kind]}`, part: null, load: async () => bytes }],
      prompt: CHECK_PROMPT,
      meta: { agent: CHECK_AGENT, run_id: row.run_id, tenant_id: env.AGENT_TENANT_ID || DEFAULT_TENANT_ID, step: 'read' },
    });
  } catch (error) {
    await finish(ports, bucket, row, { check: 'failed', error: error instanceof Error ? error.name : 'error', usage: { ...EMPTY_USAGE, cost_usd: RESERVE_CENTS / 100 } });
    return { ok: false, error: 'unavailable' };
  }
  if (r.status === 'nothing_readable') return refuse('unreadable');
  if (r.status === 'failed') {
    const f = r.failure;
    const known = f.usage ? addUsage(EMPTY_USAGE, f.usage, 'read') : EMPTY_USAGE;
    const maybeBilled = f.code === 'timeout' || f.code === 'provider_5xx';
    await finish(ports, bucket, row, { check: 'failed', error: f.code, usage: maybeBilled ? { ...known, cost_usd: known.cost_usd + UNANSWERED_CENTS / 100 } : known });
    return { ok: false, error: 'unavailable' };
  }
  const result = checkResult(r.reading);
  await finish(ports, bucket, row, {
    check: 'done', result, usage: addUsage(EMPTY_USAGE, r.result.usage, 'read'),
    output: { is_drawing: result.is_drawing, pages, kind: row.kind, missing: result.missing.length, price: result.price.length, injection_suspected: r.reading.injection_suspected === true },
  });
  return { ok: true, result };
}

// ----- mail -----

/** The mail holds the fixed texts only; the result is in the PDF. */
export function resultMail(i: { mailId: string; email: string; language: string; pdf: Uint8Array }): OutboundMail {
  const lang = customerLanguage(i.language);
  const tx = (key: CustomerKey<'drawing_check'>) => customerText(lang, 'drawing_check', key);
  const lines = [greeting(lang, null), '', tx('intro'), tx('first_check'), '', tx('next'), '', tx('not_you'), '', customerText(lang, 'common', 'regards'), 'Microns Hub', SITE_ORIGIN];
  return {
    from: NOTIFY_FROM,
    to: [i.email],
    reply_to: DEFAULT_NOTIFY_TO,
    subject: tx('subject'),
    text: lines.join('\n'),
    html: `<div lang="${lang}" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#23282B">${lines.map((l) => (l === '' ? '<br>' : `<div>${escapeHtml(l)}</div>`)).join('')}</div>`,
    headers: { 'Auto-Submitted': 'auto-generated' },
    attachments: [{ filename: 'microns-hub-drawing-check.pdf', content_base64: bytesToBase64(i.pdf), content_type: 'application/pdf' }],
    // The PDF of a check never changes, so a second try of the same mail is the same mail for the provider.
    idempotency_key: `drawing-check:${i.mailId}`,
  };
}

export type MailOutcome = 'sent' | 'expired' | 'limited' | 'failed';

/** One mail per check and address (rpc drawing_check_mail_begin). A repeated request that was sent already sends nothing. */
export async function mailCheck(ports: CheckPorts, i: { token: string; email: string; marketing: boolean; country: string | null }): Promise<MailOutcome> {
  const row = await checkByToken(ports.db, i.token, ports.clock.now());
  if (!row || row.status !== 'done' || !row.reading?.is_drawing) return 'expired';
  const begun = await ports.db.rpc<{ ok?: unknown; id?: string; status?: string }>('drawing_check_mail_begin', { p_check_id: row.id, p_email: i.email });
  if (begun?.ok !== true || !begun.id) return 'limited';
  if (begun.status !== 'sent') {
    const pdf = await renderCheckPdf({ language: row.language, date: new Date(row.created_at), result: row.reading });
    const out = await ports.mailer.send(resultMail({ mailId: begun.id, email: i.email, language: row.language, pdf })).catch(() => null);
    // 409: the key was used already, so an earlier try arrived.
    const sent = out !== null && (out.ok || (out.status === 409 && !out.retryable));
    await ports.db.update('drawing_check_mails', { status: sent ? 'sent' : 'failed' }, { filters: [['id', 'eq', begun.id]] });
    if (!sent) {
      console.error(formatLogLine(LOG_PREFIX, 'drawing check mail failed', { check: row.id, status: out === null || out.ok ? 'throw' : out.status }));
      return 'failed';
    }
  }
  // The same as the news box of the quote form: the address is typed, not proven, so it must confirm before any news.
  if (i.marketing && !(await hasConsent(ports.db, i.email, 'marketing_email'))) {
    await recordConsent(ports.db, { email: i.email, purpose: 'marketing_email', granted: true, source: 'drawing_check', text_version: `${CHECK_MARKETING_VERSION}.${customerLanguage(row.language)}`, ip_country: i.country });
  }
  return 'sent';
}

// ----- deletion -----

/**
 * Deletes what is older than one day (decision D-16) and the files of checks that became a quote request (rules: rpc
 * drawing_check_cleanup). Not gated: it runs with the flag off, too. Returns the number of deleted checks.
 */
export async function cleanChecks(db: Db, bucket: Pick<CheckBucket, 'delete'> | undefined, now: Date): Promise<number> {
  let deleted = 0;
  let gone: string[] = [];
  for (let i = 0; i < CLEAN_ROUNDS; i++) {
    const r = await db.rpc<{ files: string[]; checks_deleted: number }>('drawing_check_cleanup', { p_now: now.toISOString(), p_files: gone });
    deleted += r.checks_deleted;
    if (r.files.length === 0) return deleted;
    if (!bucket) throw new Error('drawing checks: no file storage');
    await bucket.delete(r.files);
    gone = r.files;
  }
  return deleted;
}
