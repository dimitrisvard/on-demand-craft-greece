// The unchanged supabase-js 2.101.1 client (auth-js) against the /auth/v1 surface in-process: the answers have the
// shapes, codes and statuses the client needs (wire §2). The full conformance suite is test/compat (WP7-11).

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { handleAuth } from '../../../src/data-plane/auth/router';
import { harness, seedUser, type Harness } from './harness';

const ORIGIN = 'https://www.micronshub.eu';

function memoryStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } {
  const items = new Map<string, string>();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v), removeItem: (k) => void items.delete(k) };
}

function client(h: Harness, o: { failToken?: () => boolean } = {}): SupabaseClient {
  const routed = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/auth/v1/')) throw new Error(`unexpected request ${url.pathname}`);
    if (o.failToken?.() && url.pathname === '/auth/v1/token') h.driver.failNext = 1;
    return handleAuth(request, url.pathname.slice('/auth/v1/'.length), h.opts);
  }) as typeof fetch;
  return createClient(ORIGIN, 'microns-public-anon-key', {
    auth: { persistSession: true, storage: memoryStorage(), autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: routed },
  });
}

describe('auth-js against the surface', () => {
  it('signUp, signInWithPassword, getUser, updateUser, refreshSession and signOut', async () => {
    const h = harness();
    const sb = client(h);
    const events: string[] = [];
    sb.auth.onAuthStateChange((event) => { events.push(event); });

    const up = await sb.auth.signUp({ email: 'client@example.test', password: 'secret-pass', options: { data: { first_name: 'Ada' } } });
    expect(up.error).toBeNull();
    expect(up.data.session?.access_token).toBeTruthy();
    expect(up.data.user?.user_metadata).toEqual({ first_name: 'Ada' });

    const wrong = await sb.auth.signInWithPassword({ email: 'client@example.test', password: 'not-it' });
    expect(wrong.error).toMatchObject({ name: 'AuthApiError', status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' });

    const signIn = await sb.auth.signInWithPassword({ email: 'client@example.test', password: 'secret-pass' });
    expect(signIn.error).toBeNull();
    const first = signIn.data.session!;

    const got = await sb.auth.getUser();
    expect(got.error).toBeNull();
    expect(got.data.user?.email).toBe('client@example.test');

    const data = await sb.auth.updateUser({ data: { last_name: 'Lovelace' } });
    expect(data.error).toBeNull();
    expect(data.data.user?.user_metadata).toEqual({ first_name: 'Ada', last_name: 'Lovelace' });

    const same = await sb.auth.updateUser({ password: 'secret-pass' });
    expect(same.error).toMatchObject({ status: 422, code: 'same_password' });

    const refreshed = await sb.auth.refreshSession();
    expect(refreshed.error).toBeNull();
    expect(refreshed.data.session?.refresh_token).not.toBe(first.refresh_token);
    expect(refreshed.data.session?.user.id).toBe(first.user.id);

    const out = await sb.auth.signOut();
    expect(out.error).toBeNull();
    const after = await client(h).auth.getUser(refreshed.data.session!.access_token);
    expect(after.error).toBeTruthy();
    expect(events).toEqual(expect.arrayContaining(['SIGNED_IN', 'USER_UPDATED', 'TOKEN_REFRESHED', 'SIGNED_OUT']));
  });

  it('sign-up errors: user_already_exists, weak password with reasons', async () => {
    const h = harness();
    await seedUser(h, { email: 'taken@example.test' });
    const sb = client(h);
    const taken = await sb.auth.signUp({ email: 'taken@example.test', password: 'secret-pass' });
    expect(taken.error).toMatchObject({ status: 422, code: 'user_already_exists', message: 'User already registered' });
    const weak = await sb.auth.signUp({ email: 'new@example.test', password: '123' });
    expect(weak.error).toMatchObject({ name: 'AuthWeakPasswordError', status: 422, code: 'weak_password', reasons: ['length'] });
  });

  it('resetPasswordForEmail answers without an error for known and unknown addresses', async () => {
    const h = harness();
    await seedUser(h, { email: 'person@example.test' });
    const sb = client(h);
    for (const email of ['person@example.test', 'nobody@example.test']) {
      const result = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${ORIGIN}/reset-password` });
      expect(result).toEqual({ data: {}, error: null });
    }
  });

  it('a 503 on refresh is retried by the client and the session is kept (no SIGNED_OUT)', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    let failures = 0;
    const sb = client(h, { failToken: () => failures-- > 0 });
    expect((await sb.auth.signInWithPassword({ email: user.email, password: user.password })).error).toBeNull();
    const events: string[] = [];
    sb.auth.onAuthStateChange((event) => { events.push(event); });
    failures = 1;
    const result = await sb.auth.refreshSession();
    expect(result.error).toBeNull();
    expect(failures).toBeLessThan(0);
    expect(events).not.toContain('SIGNED_OUT');
    expect(events).toContain('TOKEN_REFRESHED');
    expect((await sb.auth.getSession()).data.session?.user.email).toBe(user.email);
  });
});
