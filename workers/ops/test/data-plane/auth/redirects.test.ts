// redirect_to allow-list (§4.9.3) and its T2 runtime guard (§5.5 seam 3). t2SeamsAllowed itself is tested with
// the bridge (WP7-7); here it is replaced, so each refusal of this module is shown on its own.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const seams = vi.hoisted(() => ({ allowed: false, calls: [] as Array<{ env: object; url: string }> }));
vi.mock('../../../../shared/src/data/t2-bridge', () => ({
  t2SeamsAllowed: (env: object, url: URL) => {
    seams.calls.push({ env, url: url.href });
    return seams.allowed;
  },
}));

import { checkRedirect, fallbackRedirect, resetRedirectCache, type RedirectContext } from '../../../src/data-plane/auth/redirects';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { harness, T0, type Harness } from './harness';

let h: Harness;

function context(env: Partial<DataPlaneEnv> = {}, requestUrl = 'https://www.micronshub.eu/auth/v1/recover', nowMs = T0): RedirectContext {
  return { env: { ...h.env, ...env } as DataPlaneEnv, driver: h.driver, requestUrl: new URL(requestUrl), nowMs };
}

beforeEach(() => {
  resetRedirectCache();
  seams.allowed = false;
  seams.calls.length = 0;
  h = harness({ env: { AUTH_REDIRECT_HOSTS: ' Preview.Microns.TEST , extra.example ' } });
  h.driver.exec("INSERT INTO tenants (id, slug, name, is_active) VALUES (?, 'acme', 'Acme', 1)", crypto.randomUUID());
  h.driver.exec("INSERT INTO tenants (id, slug, name, is_active) VALUES (?, 'sleepy', 'Sleepy', 0)", crypto.randomUUID());
  h.driver.exec("INSERT INTO tenants (id, slug, name, is_active) VALUES (?, 'files', 'Reserved', 1)", crypto.randomUUID());
});
afterEach(() => {
  resetRedirectCache();
});

describe('redirect allow-list', () => {
  it('accepts www, an active tenant label and an exact extra host', async () => {
    const c = context();
    expect(await checkRedirect('https://www.micronshub.eu/reset-password', c)).toBe('https://www.micronshub.eu/reset-password');
    expect(await checkRedirect('https://acme.micronshub.eu/reset-password?x=1', c)).toBe('https://acme.micronshub.eu/reset-password?x=1');
    expect(await checkRedirect('https://preview.microns.test/reset-password', c)).toBe('https://preview.microns.test/reset-password');
    expect(await checkRedirect('https://extra.example/', c)).toBe('https://extra.example/');
  });

  it('refuses an inactive tenant, a reserved label, deeper labels, the apex and foreign hosts', async () => {
    const c = context();
    for (const url of [
      'https://sleepy.micronshub.eu/reset-password',
      'https://files.micronshub.eu/reset-password',
      'https://mcp.micronshub.eu/',
      'https://a.acme.micronshub.eu/',
      'https://micronshub.eu/',
      'https://nobody.micronshub.eu/',
      'https://evil.example/',
      'https://www.micronshub.eu.evil.example/',
      'https://sub.preview.microns.test/',
      'https://extra.example.evil/',
    ]) expect(await checkRedirect(url, c), url).toBeNull();
  });

  it('refuses http:, a port, userinfo tricks, relative and malformed values', async () => {
    const c = context();
    for (const url of [
      'http://www.micronshub.eu/reset-password',
      'https://www.micronshub.eu:8443/reset-password',
      'https://www.micronshub.eu@evil.example/',
      'https://user:pass@www.micronshub.eu/',
      'https://evil.example\\@www.micronshub.eu/',
      'https:\\\\evil.example/',
      '//evil.example/',
      '/reset-password',
      'javascript:alert(1)',
      'https://www.micronshub.eu/\nSet-Cookie:x',
      ' https://www.micronshub.eu/',
      '',
      null,
      undefined,
      42,
      `https://www.micronshub.eu/${'a'.repeat(2100)}`,
    ]) expect(await checkRedirect(url, c), String(url)).toBeNull();
  });

  it('normalises path traversal and drops a fragment, so the Location is what was checked', async () => {
    const c = context();
    expect(await checkRedirect('https://www.micronshub.eu/a/../../reset-password#frag', c)).toBe('https://www.micronshub.eu/reset-password');
    expect(await checkRedirect('https://WWW.MICRONSHUB.EU/%2e%2e/reset-password', c)).toBe('https://www.micronshub.eu/reset-password');
    expect(await checkRedirect('https://www.micronshub.eu', c)).toBe('https://www.micronshub.eu/');
    // The path rule applies to the normalised path.
    expect(await checkRedirect('https://www.micronshub.eu/reset-password/../api/track', c)).toBeNull();
    expect(await checkRedirect('https://WWW.MICRONSHUB.EU/%2e%2e/x', c)).toBeNull();
    expect(await checkRedirect('https://evil.example/..%2F@www.micronshub.eu/', c)).toBeNull();
  });

  it('accepts only the app pages /reset-password and / on an allowed host; the query may stay', async () => {
    const c = context();
    expect(await checkRedirect('https://www.micronshub.eu/?lang=de', c)).toBe('https://www.micronshub.eu/?lang=de');
    expect(await checkRedirect('https://www.micronshub.eu/reset-password?lang=de', c)).toBe('https://www.micronshub.eu/reset-password?lang=de');
    for (const host of ['https://www.micronshub.eu', 'https://acme.micronshub.eu', 'https://preview.microns.test', 'https://extra.example']) {
      for (const path of [
        '/api/marketing?action=track&type=click',
        '/api/track?x=1',
        '/api/',
        '/auth/v1/verify?token=x&type=recovery',
        '/rest/v1/customers',
        '/storage/v1/object/public/x',
        '/functions/v1/x',
        '/realtime/v1/websocket',
        '/__t2/data',
        '/login',
        '/customer/dashboard',
        '/reset-password/',
        '/Reset-Password',
        '/reset-password.html',
        '/%72eset-password',
        '//www.micronshub.eu/',
      ]) expect(await checkRedirect(`${host}${path}`, c), `${host}${path}`).toBeNull();
    }
  });

  it('caches a tenant answer for 60 s; a failed lookup refuses and is not cached', async () => {
    const c = context();
    expect(await checkRedirect('https://acme.micronshub.eu/', c)).not.toBeNull();
    h.driver.exec("UPDATE tenants SET is_active = 0 WHERE slug = 'acme'");
    expect(await checkRedirect('https://acme.micronshub.eu/', context({}, undefined, T0 + 59_000))).not.toBeNull();
    expect(await checkRedirect('https://acme.micronshub.eu/', context({}, undefined, T0 + 60_000))).toBeNull();

    resetRedirectCache();
    h.driver.exec("UPDATE tenants SET is_active = 1 WHERE slug = 'acme'");
    h.driver.failNext = 1;
    expect(await checkRedirect('https://acme.micronshub.eu/', c)).toBeNull();
    expect(await checkRedirect('https://acme.micronshub.eu/', c)).not.toBeNull();
  });

  it('localhost and 127.0.0.1 only under the T2 guard (T2_DATA_ADMIN = 1 and the seam check)', async () => {
    const loopback = ['http://localhost:8787/reset-password', 'http://127.0.0.1:19001/reset-password'];
    // No T2 var: refused without asking the seam.
    for (const url of loopback) expect(await checkRedirect(url, context())).toBeNull();
    expect(seams.calls).toHaveLength(0);
    // T2 var set but the seam refuses (a production binding, or a request host that is not loopback).
    for (const url of loopback) expect(await checkRedirect(url, context({ T2_DATA_ADMIN: '1' }, 'https://www.micronshub.eu/auth/v1/recover'))).toBeNull();
    expect(seams.calls.map((call) => call.url)).toEqual(['https://www.micronshub.eu/auth/v1/recover', 'https://www.micronshub.eu/auth/v1/recover']);
    // Both hold.
    seams.allowed = true;
    for (const url of loopback) expect(await checkRedirect(url, context({ T2_DATA_ADMIN: '1' }, 'http://127.0.0.1:8787/auth/v1/recover'))).toBe(url);
    // The path rule holds on loopback too.
    expect(await checkRedirect('http://127.0.0.1:19001/api/track', context({ T2_DATA_ADMIN: '1' }, 'http://127.0.0.1:8787/auth/v1/recover'))).toBeNull();
    // Never another http host, never loopback without a port, never another T2 value.
    expect(await checkRedirect('http://www.micronshub.eu/', context({ T2_DATA_ADMIN: '1' }))).toBeNull();
    expect(await checkRedirect('http://localhost/reset-password', context({ T2_DATA_ADMIN: '1' }))).toBeNull();
    expect(await checkRedirect('http://localhost:8787/', context({ T2_DATA_ADMIN: 'true' }))).toBeNull();
  });

  it('the fallback is ${SITE_ORIGIN}/', () => {
    expect(fallbackRedirect({ SITE_ORIGIN: 'https://www.micronshub.eu' })).toBe('https://www.micronshub.eu/');
    expect(fallbackRedirect({ SITE_ORIGIN: 'https://www.micronshub.eu/' })).toBe('https://www.micronshub.eu/');
  });
});
