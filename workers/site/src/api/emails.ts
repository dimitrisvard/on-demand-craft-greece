// /api/emails in microns-site: the unchanged Vercel handler api/emails.js, run through the shared @vercel/node shim
// (workers/shared/src/compat/vercel-node.ts) with a 30 s deadline.
//
// The module is imported lazily on the first /api/emails request, never at Worker startup: api/emails.js builds
// its Resend client at module scope (it throws without RESEND_API_KEY), and a module-scope failure must fail only
// this route, never the SEO paths or the other endpoints. A module whose evaluation failed is not evaluated again
// in this isolate: the cached import rejects with the same error on every later request (500), as configuration
// cannot change within an isolate (the bundler's lazy initialiser also rethrows its first error).
//
// The quote mail (action rfq-pdf) gets one thing the browser does not send: the portal link of the customer, made by
// microns-ops (OpsApi.quoteLink) and handed to the handler as the body field `quoteLink`. What a caller sends in that field is
// dropped, and the handler takes an address of our own access page only. The link signs the customer in, so it goes into the mail only: not into the answer, not into a log line.
// No link, an error or no answer within LINK_TIMEOUT_MS: the mail goes out without it.

import { runNodeHandler, type VercelHandler } from '../../../shared/src/compat/vercel-node';
import { logLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, Principal } from '../../../shared/src/http/rpc';
import { requestLanguage } from '../../../shared/src/mail/customer-messages.js';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';

/** Deadline of a site-local handler, from the call to res.end(). */
export const LOCAL_TIMEOUT_MS = 30_000;
/** How long a quote mail waits for its portal link. */
export const LINK_TIMEOUT_MS = 4_000;

export interface LocalInput {
  request: Request;
  env: Env;
  ctx: ExecutionContext;
  /** Path + query the handler sees as req.url (rewrite merged, gate overrides applied). */
  functionUrl: string;
  /** Raw body bytes (null for GET/HEAD); the request body itself is never read. */
  body: Uint8Array | null;
  /** The verified caller; the Vercel handler itself never sees it. */
  principal: Principal;
}

export type HandlerModule = { default: VercelHandler };

/**
 * Copies these env values into process.env before a handler module is first evaluated. The runtime already fills
 * process.env from vars and secrets (nodejs_compat); the copy keeps the module-scope reads equal to `env` wherever
 * that population is not available (unit tests in Node). Values are never logged.
 */
export function syncProcessEnv(env: Env, names: readonly (keyof Env)[]): void {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  if (!proc?.env) return;
  for (const name of names) {
    const value = env[name];
    if (typeof value === 'string' && value !== '' && proc.env[name] !== value) proc.env[name] = value;
  }
}

let emailsModule: Promise<HandlerModule> | undefined;

function loadEmails(): Promise<HandlerModule> {
  emailsModule ??= import('../../../../api/emails.js') as Promise<HandlerModule>;
  return emailsModule;
}

async function quoteLinkFor(i: LocalInput, fields: Record<string, unknown>): Promise<string | null> {
  const ops = i.env.OPS as (Fetcher & OpsApiRpc) | undefined;
  const { rfqNumber, customerEmail, language } = fields;
  if (!ops?.quoteLink || !['STAFF', 'ADMIN'].includes(i.principal.class) || typeof rfqNumber !== 'string' || typeof customerEmail !== 'string') return null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), LINK_TIMEOUT_MS); });
    const link = await Promise.race([ops.quoteLink({ rfq_number: rfqNumber, email: customerEmail, language: requestLanguage({ language, country: fields.country }) }), late]);
    return typeof link === 'string' ? link : null;
  } catch {
    logLine(LOG_PREFIX, 'quote link not available', {});
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The body for the handler: that of a quote mail with the link of its customer, any other as it came. */
async function bodyWithLink(i: LocalInput): Promise<Uint8Array | null> {
  let fields: unknown;
  try {
    fields = i.body ? JSON.parse(new TextDecoder().decode(i.body)) : null;
  } catch {
    return i.body; // the handler answers it
  }
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) return i.body;
  const { quoteLink: _dropped, ...rest } = fields as Record<string, unknown>;
  if ((rest.action || new URL(i.functionUrl, 'http://localhost').searchParams.get('action')) !== 'rfq-pdf') return i.body;
  const link = await quoteLinkFor(i, rest);
  return new TextEncoder().encode(JSON.stringify(link ? { ...rest, quoteLink: link } : rest));
}

export async function handleEmails(i: LocalInput): Promise<Response> {
  syncProcessEnv(i.env, ['RESEND_API_KEY']);
  const mod = await loadEmails();
  const body = await bodyWithLink(i);
  return runNodeHandler(mod.default, {
    request: i.request,
    functionUrl: i.functionUrl,
    body,
    ctx: i.ctx,
    timeoutMs: LOCAL_TIMEOUT_MS,
    logPrefix: LOG_PREFIX,
  });
}
