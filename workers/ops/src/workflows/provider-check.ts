// ProviderCheckWorkflow ('provider-check', binding PROVIDER_CHECK): one harmless call per outside provider from inside
// microns-ops, to learn whether the stored credential is accepted (roadmap WP 0). Started by hand only
// (.github/workflows/ops-diagnostics.yml, input `providers`: `wrangler workflows trigger provider-check`); no schedule.
//
//   resend            GET /domains. 200 = valid; 401/403 with error name restricted_api_key = valid (a sending-only key);
//                     any other 401/403 and the 400 "API key is invalid" (validation_error) = rejected
//   telegram          getMe. 200 = valid; 401, and 404 (a token of the wrong shape) = rejected
//   telegram_webhook  getWebhookInfo: host and path of the webhook, not_set when there is none
//   google_oauth      token request with an invalid code: invalid_grant = valid client; invalid_client and
//                     unauthorized_client = rejected
//   apollo            the key the look-up uses (enrichment/key.ts), GET /api/v1/auth/health: is_logged_in true = valid, false = rejected (it answers 200 either way)
//   ai_anthropic      one message of at most 8 tokens on the classify model through the AI Gateway
//   ai_gemini         the same on the first model of the translation chain; these two are the only paid calls
// Answers checked against the live endpoints with invalid keys on 2026-12-24 (resend, google, apollo) and the
// providers' documentation.
// Rules
//   - A result is exactly valid | rejected | not_set | error:<HTTP status> | error:network | error:timeout |
//     error:other; only telegram_webhook may instead be a host and path (no query, no user info, a path segment that
//     could be a token is masked). No key, account name or answer text is returned, logged or stored in a step result.
//   - A 402 of the gateway shows as error:402. A gateway call that answered 200 but was cut at the token limit is valid.
//   - Nothing is written anywhere and nothing is retried (retries 0), so one run makes each call at most once.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from 'cloudflare:workers';
import { isConfigMissing } from '../agents/config';
import { LLM_ROUTES } from '../agents/gateway';
import { GEMINI_MODELS } from '../content/gemini-chain';
import { tenantOf } from '../content/flag';
import type { Db } from '../db/postgrest';
import { dbFromEnv } from '../db/factory';
import { apolloKey } from '../enrichment/key';
import type { OpsEnv } from '../env';
import { GOOGLE_TOKEN, TELEGRAM_API } from '../ports/http-adapters';
import { makeP5Ports, type P5Ports, type TextLlmMeta, type TextLlmResult } from '../ports/p5';

export const PROVIDER_STEP: WorkflowStepConfig = { retries: { limit: 0, delay: 0 }, timeout: '1 minute' };
export const CHECK_TIMEOUT_MS = 15_000;
const LLM_TIMEOUT_MS = 30_000;
const LLM_MAX_TOKENS = 8;
const LLM_TEXT = 'Reply with OK';

export type ProviderState = 'valid' | 'rejected' | 'not_set' | `error:${string}`;

export interface ProviderCheckDeps {
  env: OpsEnv;
  db: () => Db;
  step: WorkflowStep;
  textLlm: () => P5Ports['textLlm'];
  fetch?: typeof fetch;
}

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

const isSet = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '';
const trimBase = (url: string): string => url.replace(/\/+$/, '');

/** Fixed code of a thrown error, never its text (a fetch error can name a URL that holds a token). */
export function thrownState(e: unknown): ProviderState {
  if (isConfigMissing(e)) return 'not_set';
  const name = e instanceof Error ? e.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return 'error:timeout';
  return name === 'TypeError' ? 'error:network' : 'error:other';
}

export function resendState(a: Answer): ProviderState {
  if (a.status === 200) return 'valid';
  if (a.status === 401 || a.status === 403) return a.body.name === 'restricted_api_key' ? 'valid' : 'rejected';
  if (a.status === 400 && /api key is invalid/i.test(String(a.body.message ?? ''))) return 'rejected';
  return `error:${a.status}`;
}

export function telegramState(a: Answer): ProviderState {
  if (a.status === 200) return a.body.ok === true ? 'valid' : 'error:200';
  return a.status === 401 || a.status === 404 ? 'rejected' : `error:${a.status}`;
}

/** Host and path of a webhook URL; a segment that is long or holds a character outside a plain path name is masked. */
export function webhookPlace(url: unknown): string {
  if (typeof url !== 'string' || url === '') return 'not_set';
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'error:other';
  }
  const path = u.pathname.split('/').map((s) => (/^[A-Za-z0-9._-]{0,32}$/.test(s) ? s : '<masked>')).join('/');
  return `${u.hostname}${path}`;
}

export function googleState(a: Answer): ProviderState {
  if (a.body.error === 'invalid_grant') return 'valid';
  if (a.body.error === 'invalid_client' || a.body.error === 'unauthorized_client') return 'rejected';
  return `error:${a.status}`;
}

export function apolloState(a: Answer): ProviderState {
  if (a.status === 200 && typeof a.body.is_logged_in === 'boolean') return a.body.is_logged_in ? 'valid' : 'rejected';
  return a.status === 401 || a.status === 403 ? 'rejected' : `error:${a.status}`;
}

export function llmState(r: TextLlmResult): ProviderState {
  if (r.ok || r.status === 200) return 'valid';
  if (r.status === 401 || r.status === 403) return 'rejected';
  if (r.status !== null) return `error:${r.status}`;
  return r.code === 'timeout' ? 'error:timeout' : 'error:network';
}

export async function runProviderCheck(instanceId: string, d: ProviderCheckDeps): Promise<Record<string, string>> {
  const { env, step } = d;
  const call = async (url: string, init: RequestInit = {}): Promise<Answer> => {
    const response = await (d.fetch ?? fetch)(url, { ...init, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    const body: unknown = await response.json().catch(() => null);
    return { status: response.status, body: typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {} };
  };
  const meta = (name: string): TextLlmMeta => ({ agent: 'provider_check', run_id: instanceId, tenant_id: tenantOf(env), step: name, prompt: 'provider_check' });
  const telegram = `${trimBase(env.TELEGRAM_API_BASE ?? TELEGRAM_API)}/bot${env.TELEGRAM_BOT_TOKEN}`;

  const checks: Record<string, () => Promise<string>> = {
    resend: async () => {
      if (!isSet(env.RESEND_API_KEY)) return 'not_set';
      const base = trimBase(env.RESEND_API_BASE ?? 'https://api.resend.com');
      return resendState(await call(`${base}/domains`, { headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'user-agent': 'microns-ops' } }));
    },
    telegram: async () => (isSet(env.TELEGRAM_BOT_TOKEN) ? telegramState(await call(`${telegram}/getMe`)) : 'not_set'),
    telegram_webhook: async () => {
      if (!isSet(env.TELEGRAM_BOT_TOKEN)) return 'not_set';
      const a = await call(`${telegram}/getWebhookInfo`);
      const state = telegramState(a);
      return state === 'valid' ? webhookPlace((a.body.result as { url?: unknown } | undefined)?.url) : state;
    },
    google_oauth: async () => {
      if (!isSet(env.GOOGLE_CLIENT_ID) || !isSet(env.GOOGLE_CLIENT_SECRET) || !isSet(env.GOOGLE_REDIRECT_URI)) return 'not_set';
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code: 'provider-check-invalid-code',
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: env.GOOGLE_REDIRECT_URI,
      });
      return googleState(await call(env.GOOGLE_TOKEN_URL ?? GOOGLE_TOKEN, { method: 'POST', body }));
    },
    apollo: async () => {
      const key = await apolloKey(env, d.db());
      return key ? apolloState(await call('https://api.apollo.io/api/v1/auth/health', { headers: { 'x-api-key': key, accept: 'application/json' } })) : 'not_set';
    },
    ai_anthropic: async () =>
      llmState(await d.textLlm().anthropic({ model: LLM_ROUTES.classify.model, maxTokens: LLM_MAX_TOKENS, userText: LLM_TEXT, timeoutMs: LLM_TIMEOUT_MS, meta: meta('ai_anthropic') })),
    ai_gemini: async () =>
      llmState(await d.textLlm().gemini({ model: GEMINI_MODELS[0], prompt: LLM_TEXT, temperature: 0, maxOutputTokens: LLM_MAX_TOKENS, timeoutMs: LLM_TIMEOUT_MS, meta: meta('ai_gemini') })),
  };

  const out: Record<string, string> = {};
  for (const [name, check] of Object.entries(checks)) {
    // The step callback never throws; the outer catch covers a step timeout of the runtime.
    out[name] = await step.do(name, PROVIDER_STEP, () => check().catch(thrownState)).catch(() => 'error:other');
  }
  return out;
}

export class ProviderCheckWorkflow extends WorkflowEntrypoint<OpsEnv, unknown> {
  async run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep): Promise<unknown> {
    return runProviderCheck(event.instanceId, { env: this.env, db: () => dbFromEnv(this.env), step, textLlm: () => makeP5Ports(this.env).textLlm });
  }
}
