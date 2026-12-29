// scripts/diagnostics.mjs (roadmap WP 0): the filters that keep personal data out of the public action logs, the KV
// mirror comparison, the read-only queries on the migrated schema, and the shape of ops-diagnostics.yml.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSqliteDriver } from '../../../shared/test/helpers/sqlite-driver';

interface FlagRow { key: string; tenant_id: string; enabled: number; value: string; rev: number }
interface Diagnostics {
  FLAG_SQL: string;
  COUNT_QUERIES: Record<string, string>;
  PROVIDERS: string[];
  redact(v: unknown): unknown;
  label(v: unknown): unknown;
  state(name: string, v: unknown): string;
  kvKeyOf(row: FlagRow): string;
  mirrorState(row: FlagRow, raw: string | null): string;
  providerReport(text: string): { code: number; lines: string[] };
  failureText(status: number, codes: number[]): string;
  ruleLine(rule: unknown): string;
}
const SCRIPT: string = new URL('../../scripts/diagnostics.mjs', import.meta.url).href;
const d = (await import(/* @vite-ignore */ SCRIPT)) as Diagnostics;
const TENANT = '00000000-0000-0000-0000-000000000001';

describe('filters', () => {
  it('redact: addresses, long texts, phone numbers and chat ids go, settings stay', () => {
    expect(redactAll({ mode: 'assist', recipient: 'a@b.example', note: 'x'.repeat(81), tel: '+30 697', chat: -1001234567890, days: [3, 4], on: true, day: '2026-12-15', 'a@b.example': 1 }))
      .toEqual({ mode: 'assist', recipient: '<redacted>', note: '<redacted>', tel: '<redacted>', chat: '<redacted>', days: [3, 4], on: true, day: '2026-12-15', '<redacted>': 1 });
  });
  const redactAll = (v: unknown) => d.redact(v);

  it('label: enum values and file names only', () => {
    expect(['web', 'content_daily.translate', '2026-12-14', '0017_seo.sql', 5, null].map(d.label)).toEqual(['web', 'content_daily.translate', '2026-12-14', '0017_seo.sql', 5, null]);
    expect(['a@b.example', 'two words', 'x'.repeat(65), ''].map(d.label)).toEqual(Array(4).fill('(other)'));
  });

  it('provider results: only the fixed words and a webhook host and path are printed', () => {
    expect(d.state('resend', 'valid')).toBe('valid');
    expect(d.state('ai_gemini', 'error:402')).toBe('error:402');
    expect(d.state('resend', 'www.example.com/x')).toBe('unreadable');
    expect(d.state('telegram_webhook', 'www.example.com/functions/v1/bot')).toBe('www.example.com/functions/v1/bot');
    expect(d.state('telegram_webhook', 'www.example.com/bot?token=1')).toBe('unreadable');
    const done = d.providerReport(`noise\n${JSON.stringify({ id: 'x', status: 'complete', output: { resend: 'valid', apollo: 're_key' } })}`);
    expect(done.code).toBe(0);
    expect(done.lines).toHaveLength(d.PROVIDERS.length);
    expect(done.lines).toContain('resend: valid');
    expect(done.lines).toContain('apollo: unreadable');
    expect(d.providerReport('{"status":"running"}').code).toBe(3);
    expect(d.providerReport('').code).toBe(3);
    expect(d.providerReport('{"status":"errored","error":{"message":"secret"}}')).toEqual({ code: 1, lines: ['the instance ended errored'] });
  });

  it('Email Routing: a forward target and a foreign address are never printed', () => {
    const line = d.ruleLine({ enabled: true, matchers: [{ type: 'literal', field: 'to', value: 'rfq@rfq.micronshub.eu' }], actions: [{ type: 'worker', value: ['microns-mail'] }] });
    expect(line).toBe('rfq@rfq.micronshub.eu -> worker microns-mail (enabled)');
    const other = d.ruleLine({ enabled: false, matchers: [{ type: 'literal', value: 'someone@micronshub.eu' }], actions: [{ type: 'forward', value: ['private@example.com'] }] });
    expect(other).toBe('<other address> -> forward (disabled)');
  });

  it('a refused part reads "not permitted"', () => {
    expect(d.failureText(403, [])).toBe('not permitted');
    expect(d.failureText(400, [10000])).toBe('not permitted');
    expect(d.failureText(500, [])).toBe('failed (HTTP 500)');
  });
});

describe('KV mirror', () => {
  const row: FlagRow = { key: 'agent.quote', tenant_id: TENANT, enabled: 1, value: '{"mode":"assist","a":{"x":1,"y":2}}', rev: 4 };
  const kv = (o: object) => JSON.stringify({ enabled: true, mode: 'assist', value: { a: { y: 2, x: 1 }, mode: 'assist' }, rev: 4, ...o });
  it('compares enabled, value (any key order), mode and rev', () => {
    expect(d.mirrorState(row, kv({}))).toBe('match');
    expect(d.mirrorState(row, kv({ enabled: false }))).toBe('differs');
    expect(d.mirrorState(row, kv({ value: {} }))).toBe('differs');
    expect(d.mirrorState(row, kv({ rev: 3 }))).toBe('behind');
    expect(d.mirrorState(row, 'on')).toBe('malformed');
    expect(d.mirrorState(row, null)).toBe('missing');
    expect(d.mirrorState({ ...row, enabled: 0 }, null)).toBe('absent_off');
    expect(d.kvKeyOf(row)).toBe('agent.quote');
    expect(d.kvKeyOf({ ...row, tenant_id: 'abc' })).toBe('t:abc:agent.quote');
  });
});

describe('queries', () => {
  it('every statement is one SELECT and runs on the migrated schema', () => {
    const { db } = createSqliteDriver() as unknown as { db: { exec(sql: string): void; prepare(sql: string): { all(): unknown[] } } };
    db.exec('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY, name TEXT)');
    for (const sql of [d.FLAG_SQL, ...Object.values(d.COUNT_QUERIES)]) {
      expect(sql).toMatch(/^SELECT [^;]*$/);
      expect(() => db.prepare(sql).all(), sql).not.toThrow();
    }
    expect((db.prepare(d.FLAG_SQL).all() as FlagRow[]).length).toBeGreaterThan(10);
  });

  it('counts the web requests whose attached files never arrived', () => {
    const { db } = createSqliteDriver() as unknown as { db: { exec(sql: string): void; prepare(sql: string): { all(): unknown[] } } };
    const parts = JSON.stringify([{ original_values: { files: ['a.step', 'b.pdf'] } }, { original_values: { files: [] } }, 'text']);
    const columns = (db.prepare('PRAGMA table_info(rfqs)').all() as Array<{ name: string; notnull: number; dflt_value: unknown }>).filter((c) => c.notnull && c.dflt_value === null && c.name !== 'id').map((c) => c.name);
    const add = (id: string, source: string, details: string) =>
      db.exec(`INSERT INTO rfqs (id, source, created_at, parts_details${columns.filter((c) => c !== 'source').map((c) => `, "${c}"`).join('')}) VALUES ('${id}', '${source}', '2026-12-29T10:00:00', '${details}'${columns.filter((c) => c !== 'source').map(() => `, '${id}'`).join('')})`);
    add('r1', 'web', parts);
    add('r2', 'web', parts);
    add('r3', 'web', '[]');
    add('r4', 'email', parts);
    db.exec("INSERT INTO rfq_files (rfq_id, file_name, file_path, file_type, file_size) VALUES ('r2', 'a.step', 'x', 'step', 1)");
    const sql = Object.entries(d.COUNT_QUERIES).find(([title]) => title.startsWith('web requests with attached files'))?.[1] ?? '';
    expect(db.prepare(sql).all().map((r) => ({ ...(r as object) }))).toEqual([{ week: '2026-12-28', with_files: 2, none_stored: 1, some_missing: 1 }]);
  });
});

describe('ops-diagnostics.yml', () => {
  const yml = readFileSync(new URL('../../../../.github/workflows/ops-diagnostics.yml', import.meta.url), 'utf8');
  it('every section has its own input; the paid check and the tail are off by default', () => {
    for (const name of ['flags', 'secret_names', 'counts', 'resources', 'providers', 'translations']) {
      expect(yml).toMatch(new RegExp(`\\n {6}${name}:\\n`));
      expect(yml).toContain(`\${{ inputs.${name}`);
    }
    expect(yml).toMatch(/providers:\n[^\n]*\n[^\n]*\n {8}type: boolean\n {8}default: false/);
    expect(yml).toMatch(/tail_seconds:\n[^\n]*\n[^\n]*\n {8}default: "0"/);
    expect(yml).not.toMatch(/secret (put|delete|bulk)|wrangler deploy|migrations apply/);
  });
});
