// The mail Worker's in-process handler (src/data/service-only.ts), PHASE7_SPEC.md §4.13 and G7-h: /rest/v1 as the
// service principal when the interceptor granted it, 401 PGRST301 "service key required" otherwise, 404 outside
// /rest/v1; and its module graph never reaches principal.ts, session-token.ts or an npm package (jose), so the mail
// bundle stays dependency-free.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { INTERNAL_DATA_ORIGIN, PUBLIC_ANON_KEY } from '../../src/data/constants';
import { createDataFetch } from '../../src/data/inprocess';
import { createServiceOnlyHandler } from '../../src/data/service-only';
import { createSqliteDriver, type SqliteD1 } from '../helpers/sqlite-driver';

const KEY = 'm'.repeat(24) + 'a'.repeat(24);

let sqlite: SqliteD1;

beforeEach(() => {
  sqlite = createSqliteDriver();
});

afterEach(() => {
  sqlite.close();
});

describe('createServiceOnlyHandler', () => {
  it('serves /rest/v1 as the service principal when the call is service', async () => {
    const handler = createServiceOnlyHandler({ driver: sqlite.driver });
    const r = await handler(new Request(`${INTERNAL_DATA_ORIGIN}/rest/v1/feature_flags?select=key&key=eq.agent.growth.hn`, { headers: { apikey: KEY } }), { service: true });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual([{ key: 'agent.growth.hn' }]);
  });

  it('refuses every other call with 401 PGRST301 "service key required" before the engine is asked', async () => {
    const handler = createServiceOnlyHandler({ driver: sqlite.driver });
    const before = sqlite.log.length;
    const r = await handler(new Request(`${INTERNAL_DATA_ORIGIN}/rest/v1/feature_flags?select=key`, { headers: { apikey: PUBLIC_ANON_KEY } }), { service: false });
    expect(r.status).toBe(401);
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await r.json()).toEqual({ code: 'PGRST301', details: null, hint: null, message: 'service key required' });
    expect(sqlite.log.length).toBe(before);
  });

  it('answers 404 with no body outside /rest/v1 (auth, storage, functions)', async () => {
    const handler = createServiceOnlyHandler({ driver: sqlite.driver });
    for (const path of ['/auth/v1/user', '/storage/v1/object/public/sitemaps/x.xml', '/functions/v1/leads-api']) {
      const r = await handler(new Request(`${INTERNAL_DATA_ORIGIN}${path}`, { headers: { apikey: KEY } }), { service: true });
      expect([r.status, await r.text()]).toEqual([404, '']);
    }
  });

  it('through the interceptor: the in-process key is service, the anon key and a short key are refused', async () => {
    const f = createDataFetch({ handler: createServiceOnlyHandler({ driver: sqlite.driver }), serviceKey: () => KEY });
    const ok = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/feature_flags?select=key&limit=1`, { headers: { apikey: KEY, authorization: `Bearer ${KEY}` } });
    expect(ok.status).toBe(200);
    const anon = await f(`${INTERNAL_DATA_ORIGIN}/rest/v1/feature_flags?select=key`, { headers: { apikey: PUBLIC_ANON_KEY } });
    expect(anon.status).toBe(401);
    const short = createDataFetch({ handler: createServiceOnlyHandler({ driver: sqlite.driver }), serviceKey: () => 'x'.repeat(31) });
    expect((await short(`${INTERNAL_DATA_ORIGIN}/rest/v1/feature_flags`, { headers: { apikey: 'x'.repeat(31) } })).status).toBe(401);
  });

  it('writes through the handler run as the service principal (the mail Worker inserts inbound e-mails)', async () => {
    const handler = createServiceOnlyHandler({ driver: sqlite.driver });
    const r = await handler(
      new Request(`${INTERNAL_DATA_ORIGIN}/rest/v1/inbound_emails?select=mailbox`, {
        method: 'POST',
        headers: { apikey: KEY, 'content-type': 'application/json', prefer: 'return=representation' },
        body: JSON.stringify({ message_id: '<m@example.test>', message_id_sha256: 'a'.repeat(64), mailbox: 'rfq', from_email: 'sender@example.test', received_at: '2026-12-06T10:00:00Z' }),
      }),
      { service: true },
    );
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual([{ mailbox: 'rfq' }]);
  });
});

describe('module graph of service-only.ts (G7-h: no npm package in the mail bundle)', () => {
  const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/data');

  function graph(entry: string): { files: Set<string>; bare: Set<string> } {
    const files = new Set<string>();
    const bare = new Set<string>();
    const visit = (file: string) => {
      if (files.has(file)) return;
      files.add(file);
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+'([^']+)'/g)) {
        const spec = m[1];
        if (/^import\s+type\s/.test(m[0].trim()) || /^export\s+type\s/.test(m[0].trim())) continue;
        if (!spec.startsWith('.')) {
          bare.add(spec);
          continue;
        }
        visit(resolve(dirname(file), spec.endsWith('.ts') ? spec : `${spec}.ts`));
      }
    };
    visit(entry);
    return { files, bare };
  }

  it('reaches neither principal.ts nor session-token.ts and imports no package', () => {
    const { files, bare } = graph(resolve(SRC, 'service-only.ts'));
    const names = [...files].map((f) => f.slice(resolve(SRC, '..').length + 1));
    expect(names).toContain('data/engine.ts');
    expect(names).toContain('data/rest.ts');
    expect(names.filter((n) => n === 'data/principal.ts' || n === 'auth/session-token.ts' || n === 'auth/supabase-jwt.ts')).toEqual([]);
    expect([...bare]).toEqual([]);
  });
});
