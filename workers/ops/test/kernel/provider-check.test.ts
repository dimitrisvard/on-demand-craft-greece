// ProviderCheckWorkflow (roadmap WP 0): every provider answer maps to one fixed word; a missing name is not_set without
// a call; each call is made once; no key, answer text or webhook token reaches the result or a stored step value.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../src/db/postgrest';
import type { OpsEnv } from '../../src/env';
import type { TextLlmResult } from '../../src/ports/p5';
import { makeP5Ports } from '../../src/ports/p5';
import { apolloState, googleState, llmState, resendState, runProviderCheck, telegramState, thrownState, webhookPlace } from '../../src/workflows/provider-check';
import { agentBindings } from '../helpers/agent-env';
import { FakeStep } from '../helpers/fake-step';
import { opsEnv } from '../helpers/ops';

const SECRET = 'SECRETVALUE';
const KEYS = {
  RESEND_API_KEY: `re_${SECRET}`, TELEGRAM_BOT_TOKEN: `123:${SECRET}`, GOOGLE_CLIENT_ID: `id-${SECRET}`, GOOGLE_CLIENT_SECRET: `cs-${SECRET}`,
  GOOGLE_REDIRECT_URI: 'https://www.example.com/callback', APOLLO_API_KEY: `ap-${SECRET}`, AI_GATEWAY_TOKEN: `gw-${SECRET}`,
};
const gateway = { gateway: () => ({ getUrl: async (p: string) => `https://gateway.example/${p}` }) } as unknown as Ai;

type Reply = { status: number; body: unknown } | Error;
const GOOD: Record<string, Reply> = {
  '/domains': { status: 200, body: { data: [{ name: `account-${SECRET}` }] } },
  '/getMe': { status: 200, body: { ok: true, result: { username: `bot-${SECRET}` } } },
  '/getWebhookInfo': { status: 200, body: { ok: true, result: { url: 'https://www.example.com/functions/v1/telegram-leads-bot?t=abc' } } },
  '/token': { status: 400, body: { error: 'invalid_grant', error_description: SECRET } },
  '/auth/health': { status: 200, body: { healthy: true, is_logged_in: true } },
  '/v1/messages': { status: 200, body: { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-4-5', content: [{ type: 'text', text: SECRET }], stop_reason: 'max_tokens', stop_sequence: null, usage: { input_tokens: 9, output_tokens: 8 } } },
  ':generateContent': { status: 200, body: { candidates: [{ content: { parts: [{ text: SECRET }] }, finishReason: 'STOP' }] } },
};

async function check(o: { stored?: string; env?: Partial<OpsEnv>; replies?: Record<string, Reply> } = {}) {
  const env = opsEnv({ ...agentBindings(), ...KEYS, AI: gateway, ...o.env } as Partial<OpsEnv>);
  const replies = { ...GOOD, ...o.replies };
  const urls: string[] = [];
  const apolloKeys: Array<string | null> = [];
  const db = { select: async () => (o.stored === undefined ? [] : [{ value: o.stored }]) } as unknown as Db;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    urls.push(url);
    if (url.endsWith('/auth/health')) apolloKeys.push(new Headers(init?.headers).get('x-api-key'));
    const reply = Object.entries(replies).find(([end]) => new URL(url).pathname.endsWith(end))?.[1];
    if (!reply) throw new Error(`unexpected ${url}`);
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const step = new FakeStep();
  const out = await runProviderCheck('diag-1', { env, db: () => db, step, fetch: fetchImpl, textLlm: () => makeP5Ports(env, { fetch: fetchImpl }).textLlm });
  return { out, urls, step, apolloKeys };
}

afterEach(() => vi.restoreAllMocks());

describe('runProviderCheck', () => {
  it('all accepted: one call each, one step each, nothing secret in the result, the steps or the logs', async () => {
    const logs: unknown[] = [];
    for (const m of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, m).mockImplementation((...a) => void logs.push(a));
    const { out, urls, step } = await check();
    expect(out).toEqual({
      resend: 'valid', telegram: 'valid', telegram_webhook: 'www.example.com/functions/v1/telegram-leads-bot', google_oauth: 'valid',
      apollo: 'valid', ai_anthropic: 'valid', ai_gemini: 'valid',
    });
    expect(urls).toHaveLength(7);
    expect(step.calls.map((c) => c.name)).toEqual(Object.keys(out));
    expect(JSON.stringify([out, [...step.cache], logs])).not.toContain(SECRET);
  });

  it('Apollo: the key that is checked is the one the look-up uses', async () => {
    expect((await check()).apolloKeys).toEqual([KEYS.APOLLO_API_KEY]);
    expect((await check({ stored: 'stored-key' })).apolloKeys).toEqual(['stored-key']);
    expect((await check({ stored: 'stored-key', env: { APOLLO_API_KEY: '' } })).out.apollo).toBe('valid');
  });

  it('a missing name is not_set and makes no call', async () => {
    const { out, urls } = await check({
      env: { RESEND_API_KEY: ' ', TELEGRAM_BOT_TOKEN: '', GOOGLE_CLIENT_SECRET: undefined, APOLLO_API_KEY: undefined, AI_GATEWAY_TOKEN: undefined } as Partial<OpsEnv>,
    });
    expect(new Set(Object.values(out))).toEqual(new Set(['not_set']));
    expect(urls).toEqual([]);
  });

  it('a 402 of the gateway is visible and not retried; a thrown fetch never leaks its text', async () => {
    const { out, urls } = await check({
      replies: {
        ':generateContent': { status: 402, body: {} },
        '/v1/messages': { status: 401, body: { error: { type: 'authentication_error', message: SECRET } } },
        '/getMe': new TypeError(`fetch failed for bot${SECRET}`),
        '/domains': new DOMException('x', 'TimeoutError') as unknown as Error,
      },
    });
    expect(out).toMatchObject({ ai_gemini: 'error:402', ai_anthropic: 'rejected', telegram: 'error:network', resend: 'error:timeout' });
    expect(urls).toHaveLength(7);
    expect(JSON.stringify(out)).not.toContain(SECRET);
  });
});

describe('answer mapping', () => {
  it('Resend: a sending-only key is valid; 400 and 401 validation errors are rejected', () => {
    expect(resendState({ status: 401, body: { name: 'restricted_api_key' } })).toBe('valid');
    expect(resendState({ status: 400, body: { name: 'validation_error', message: 'API key is invalid' } })).toBe('rejected');
    expect(resendState({ status: 401, body: { name: 'validation_error' } })).toBe('rejected');
    expect(resendState({ status: 429, body: {} })).toBe('error:429');
  });

  it('Telegram, Google, Apollo and thrown errors', () => {
    expect(telegramState({ status: 404, body: {} })).toBe('rejected');
    expect(telegramState({ status: 502, body: {} })).toBe('error:502');
    expect(googleState({ status: 401, body: { error: 'invalid_client' } })).toBe('rejected');
    expect(googleState({ status: 400, body: { error: 'redirect_uri_mismatch' } })).toBe('error:400');
    expect(apolloState({ status: 200, body: { healthy: true, is_logged_in: false } })).toBe('rejected');
    expect(apolloState({ status: 200, body: {} })).toBe('error:200');
    expect(thrownState(new Error(SECRET))).toBe('error:other');
  });

  it('model calls: cut at the token limit is valid; a missing answer is a network or timeout error', () => {
    const fail = (status: number | null, code: string) => ({ ok: false, status, code, retryable: false, message: SECRET }) as TextLlmResult;
    expect(llmState(fail(200, 'other'))).toBe('valid');
    expect(llmState(fail(403, 'other'))).toBe('rejected');
    expect(llmState(fail(null, 'timeout'))).toBe('error:timeout');
    expect(llmState(fail(null, 'server'))).toBe('error:network');
  });

  it('webhook: host and path only, a token-like segment masked', () => {
    expect(webhookPlace('')).toBe('not_set');
    expect(webhookPlace(`https://u:p@h.example.com/hook/123:${SECRET}?x=1#y`)).toBe('h.example.com/hook/<masked>');
    expect(webhookPlace('nonsense')).toBe('error:other');
  });
});
