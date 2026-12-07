// Column masks M1 and M2 (PHASE7_SPEC.md §4.6.3, §5.3): a masked column shows the marker instead of a stored protected
// value wherever it is read (select list, filter, order, the representation of a write); M1 keeps a stored protected
// value when a write carries null, '' or the marker; M2 refuses a write that carries the marker. The service principal
// reads and writes the stored values. Every value below is synthetic and built at run time.

import { expect, it } from 'vitest';

import { MASK_MARKER } from '../../../src/data/policy/masks';
import type { DataPrincipal } from '../../../src/data/types';
import { eq, type FilterSpec, type Outcome, type Row } from './harness/client';
import type { TestDb } from './harness/sqlite';
import { forEachVariant } from './harness/variants';
import { newId, PERSONAS, put, type PersonaName } from './harness/world';

const P = (name: PersonaName): DataPrincipal => PERSONAS[name].principal;

const refused = (status: 401 | 403) => ({ ok: false, status, code: '42501' });

function rowsOf(out: Outcome): Row[] {
  if (!out.ok) throw new Error(`expected success, got ${out.status} ${out.code} ${out.message}`);
  return out.rows;
}

/** A synthetic stored value, distinct per run: `<prefix>-<label>-<random>`. */
function runtimeValue(prefix: string, label: string): string {
  return [prefix, label, Math.random().toString(36).slice(2, 10)].join('-');
}

const inKeys = (keys: readonly string[]): FilterSpec => ({ column: 'key', op: 'in', value: keys });

// ===== M1: protected settings =====

/** The keys the integration settings page loads (src/pages/dashboard/SettingsPage.tsx). */
const INTEGRATION_KEYS = [
  'apollo_api_key', 'apollo_base_url', 'reddit_client_id', 'reddit_client_secret', 'reddit_user_agent',
  'telegram_bot_token', 'telegram_chat_id', 'resend_api_key', 'eu_procurement_countries', 'scraper_request_delay_ms',
] as const;

interface Settings { apollo: string; reddit: string; baseUrl: string }

/**
 * Two protected settings with a stored value (apollo_api_key, reddit_client_secret), one protected setting without a
 * value (resend_api_key, NULL), one with an empty value (telegram_bot_token, ''), and two plain settings.
 */
function seedSettings(t: TestDb): Settings {
  const s: Settings = { apollo: runtimeValue('apollo', 'key'), reddit: runtimeValue('reddit', 'secret'), baseUrl: 'https://api.example.test/v1' };
  const setting = (key: string, value: string | null, isSecret: boolean): void => {
    put(t, 'app_settings', { id: newId(), key, value, is_secret: isSecret });
  };
  setting('apollo_api_key', s.apollo, true);
  setting('reddit_client_secret', s.reddit, true);
  setting('resend_api_key', null, true);
  setting('telegram_bot_token', '', true);
  setting('apollo_base_url', s.baseUrl, false);
  setting('scraper_request_delay_ms', '1500', false);
  return s;
}

function storedSettings(t: TestDb): Record<string, unknown> {
  return Object.fromEntries(t.run('SELECT key, value FROM app_settings ORDER BY key').map((r) => [r.key, r.value]));
}

forEachVariant('mask M1 on protected settings', (world) => {
  it('a protected setting with a stored value reads as the marker, an empty one as stored, and the service principal reads the value', async () => {
    const { t, client } = world();
    const s = seedSettings(t);
    const select = { columns: ['key', 'value', 'is_secret'], where: [inKeys(INTEGRATION_KEYS)], order: [{ column: 'key' }] } as const;

    expect(rowsOf(await client.select(P('admin'), 'app_settings', select))).toEqual([
      { key: 'apollo_api_key', value: MASK_MARKER, is_secret: true },
      { key: 'apollo_base_url', value: s.baseUrl, is_secret: false },
      { key: 'reddit_client_secret', value: MASK_MARKER, is_secret: true },
      { key: 'resend_api_key', value: null, is_secret: true },
      { key: 'scraper_request_delay_ms', value: '1500', is_secret: false },
      { key: 'telegram_bot_token', value: '', is_secret: true },
    ]);
    expect(rowsOf(await client.select(P('super_admin'), 'app_settings', { columns: ['value'], where: [eq('key', 'apollo_api_key')] })))
      .toEqual([{ value: MASK_MARKER }]);
    expect(rowsOf(await client.select(P('service'), 'app_settings', { columns: ['value'], where: [eq('key', 'apollo_api_key')] })))
      .toEqual([{ value: s.apollo }]);
  });

  it('filters on a protected value test the marker, never the stored value', async () => {
    const { t, client } = world();
    const s = seedSettings(t);
    const keysWhere = async (p: PersonaName, f: FilterSpec): Promise<unknown[]> =>
      rowsOf(await client.select(P(p), 'app_settings', { columns: ['key'], where: [f], order: [{ column: 'key' }] })).map((r) => r.key);

    expect(await keysWhere('admin', eq('value', s.apollo))).toEqual([]);
    expect(await keysWhere('admin', { column: 'value', op: 'like', value: 'apollo-key-*' })).toEqual([]);
    expect(await keysWhere('admin', { column: 'value', op: 'neq', value: MASK_MARKER })).toEqual(['apollo_base_url', 'scraper_request_delay_ms', 'telegram_bot_token']);
    expect(await keysWhere('admin', eq('value', MASK_MARKER))).toEqual(['apollo_api_key', 'reddit_client_secret']);
    expect(await keysWhere('service', eq('value', s.apollo))).toEqual(['apollo_api_key']);
    expect(await keysWhere('service', { column: 'value', op: 'like', value: 'apollo-key-*' })).toEqual(['apollo_api_key']);
  });

  it('ordering by a protected value does not reveal the order of the stored values', async () => {
    const { t, client } = world();
    // Key order and stored-value order disagree: a key sorts first, its stored value last.
    put(t, 'app_settings', { id: newId(), key: 'order_a', value: runtimeValue('zzz', 'a'), is_secret: true });
    put(t, 'app_settings', { id: newId(), key: 'order_b', value: runtimeValue('aaa', 'b'), is_secret: true });
    const ordered = async (p: PersonaName, desc: boolean): Promise<unknown[]> =>
      rowsOf(await client.select(P(p), 'app_settings', {
        columns: ['key'], where: [inKeys(['order_a', 'order_b'])], order: [{ column: 'value', desc }, { column: 'key' }],
      })).map((r) => r.key);

    expect(await ordered('admin', false)).toEqual(['order_a', 'order_b']);
    expect(await ordered('admin', true)).toEqual(['order_a', 'order_b']);
    expect(await ordered('service', false)).toEqual(['order_b', 'order_a']);
  });

  it('saving back every loaded setting, empty ones as null, keeps every stored protected value and writes plain values as sent', async () => {
    const { t, client } = world();
    const s = seedSettings(t);
    const before = storedSettings(t);

    // Load as the settings page does, then save everything back in one upsert with `value || null`.
    const loaded = rowsOf(await client.select(P('admin'), 'app_settings', { columns: ['key', 'value', 'description', 'is_secret'], where: [inKeys(INTEGRATION_KEYS)] }));
    const form: Record<string, string> = Object.fromEntries(loaded.map((r) => [String(r.key), (r.value as string | null) ?? '']));
    form.apollo_base_url = 'https://api.example.test/v2';
    const upserts = Object.entries(form).map(([key, value]) => ({ key, value: value || null, updated_at: new Date().toISOString() }));
    expect(await client.insert(P('admin'), 'app_settings', upserts, { onConflict: ['key'], resolution: 'merge' })).toMatchObject({ ok: true, status: 201 });

    expect(storedSettings(t)).toEqual({
      ...before,
      apollo_api_key: s.apollo,
      reddit_client_secret: s.reddit,
      resend_api_key: null,
      telegram_bot_token: '',
      apollo_base_url: 'https://api.example.test/v2',
    });
    expect(t.run('SELECT count(*) AS n FROM app_settings')).toEqual([{ n: 6 }]);

    // The Apollo integration still sees a configured key.
    const apollo = rowsOf(await client.select(P('admin'), 'app_settings', { columns: ['value'], where: [eq('key', 'apollo_api_key')], single: true }));
    expect(apollo).toHaveLength(1);
    expect(Boolean(apollo[0].value)).toBe(true);
  });

  it('a typed new value in the bulk save replaces a stored protected value', async () => {
    const { t, client } = world();
    const s = seedSettings(t);
    const replacement = runtimeValue('apollo', 'rotated');
    const upserts = [
      { key: 'apollo_api_key', value: replacement },
      { key: 'reddit_client_secret', value: MASK_MARKER },
      { key: 'resend_api_key', value: null },
    ];
    expect(await client.insert(P('admin'), 'app_settings', upserts, { onConflict: ['key'], resolution: 'merge' })).toMatchObject({ ok: true });
    expect(storedSettings(t)).toMatchObject({ apollo_api_key: replacement, reddit_client_secret: s.reddit, resend_api_key: null });
  });

  it('a PATCH with an empty value, null or the marker keeps a protected value; a new value replaces it', async () => {
    const { t, client } = world();
    const s = seedSettings(t);
    const where = [eq('key', 'apollo_api_key')];
    for (const value of ['', null, MASK_MARKER]) {
      expect(await client.update(P('admin'), 'app_settings', { value }, where), JSON.stringify(value)).toMatchObject({ ok: true });
      expect(storedSettings(t).apollo_api_key, JSON.stringify(value)).toBe(s.apollo);
    }
    // A plain setting is written as sent, empty values included.
    expect(await client.update(P('admin'), 'app_settings', { value: '' }, [eq('key', 'apollo_base_url')])).toMatchObject({ ok: true });
    expect(storedSettings(t).apollo_base_url).toBe('');

    const replacement = runtimeValue('apollo', 'rotated');
    const out = await client.update(P('admin'), 'app_settings', { value: replacement }, where, { returning: ['key', 'value'] });
    expect(rowsOf(out)).toEqual([{ key: 'apollo_api_key', value: MASK_MARKER }]);
    expect(storedSettings(t).apollo_api_key).toBe(replacement);
  });

  it('a protected setting never becomes readable: is_secret cannot be switched off, only on', async () => {
    const { t, client } = world();
    seedSettings(t);
    const protectedRow = [eq('key', 'apollo_api_key')];
    expect(await client.update(P('admin'), 'app_settings', { is_secret: false }, protectedRow)).toMatchObject(refused(403));
    expect(await client.insert(P('admin'), 'app_settings', { key: 'apollo_api_key', is_secret: false }, { onConflict: ['key'], resolution: 'merge' }))
      .toMatchObject(refused(403));
    expect(t.run('SELECT is_secret FROM app_settings WHERE key = ?', ['apollo_api_key'])).toEqual([{ is_secret: 1 }]);

    // Unchanged is accepted, and a plain setting may be protected.
    expect(await client.update(P('admin'), 'app_settings', { is_secret: true, description: 'Apollo' }, protectedRow)).toMatchObject({ ok: true });
    expect(await client.update(P('admin'), 'app_settings', { is_secret: false, description: 'plain' }, [eq('key', 'apollo_base_url')])).toMatchObject({ ok: true });
    expect(await client.update(P('admin'), 'app_settings', { is_secret: true }, [eq('key', 'apollo_base_url')])).toMatchObject({ ok: true });
    expect(rowsOf(await client.select(P('admin'), 'app_settings', { columns: ['value'], where: [eq('key', 'apollo_base_url')] })))
      .toEqual([{ value: MASK_MARKER }]);
    expect(await client.update(P('admin'), 'app_settings', { is_secret: false }, [eq('key', 'apollo_base_url')])).toMatchObject(refused(403));

    // The service principal is not bound by the rule.
    expect(await client.update(P('service'), 'app_settings', { is_secret: false }, protectedRow)).toMatchObject({ ok: true });
  });

  it('a new protected setting given the marker stores no value, and the representation of a written protected value shows the marker', async () => {
    const { t, client } = world();
    expect(await client.insert(P('admin'), 'app_settings', { key: 'from_marker', value: MASK_MARKER, is_secret: true })).toMatchObject({ ok: true });
    expect(t.run('SELECT value FROM app_settings WHERE key = ?', ['from_marker'])).toEqual([{ value: null }]);

    const stored = runtimeValue('new', 'secret');
    const out = await client.insert(P('admin'), 'app_settings', { key: 'with_value', value: stored, is_secret: true }, { returning: ['key', 'value'] });
    expect(rowsOf(out)).toEqual([{ key: 'with_value', value: MASK_MARKER }]);
    expect(t.run('SELECT value FROM app_settings WHERE key = ?', ['with_value'])).toEqual([{ value: stored }]);

    const service = await client.insert(P('service'), 'app_settings', { key: 'service_row', value: stored, is_secret: true }, { returning: ['value'] });
    expect(rowsOf(service)).toEqual([{ value: stored }]);
  });

  it('callers without the admin role read no settings and cannot test their values', async () => {
    const { t, client } = world();
    const s = seedSettings(t);
    for (const persona of ['anon', 'customer', 'partner', 'staff', 'tenant_admin'] as const) {
      expect(rowsOf(await client.select(P(persona), 'app_settings', { columns: ['key'] })), persona).toEqual([]);
      expect(rowsOf(await client.select(P(persona), 'app_settings', { columns: ['key'], where: [eq('value', s.apollo)] })), persona).toEqual([]);
    }
  });
});

// ===== M2: sender credentials =====

interface Senders { gmail: string; resendA: string; resendB: string; empty: string; none: string; gmailConfig: Row; keyA: string; keyB: string }

function seedSenders(t: TestDb): Senders {
  const gmailConfig = {
    access_token: runtimeValue('access', 'token'),
    refresh_token: runtimeValue('refresh', 'token'),
    expires_at: 1_800_000_000_000,
    scope: 'mail.send',
  };
  // Address order and key order disagree: sender A's key sorts last.
  const keyA = runtimeValue('zzz', 'key');
  const keyB = runtimeValue('aaa', 'key');
  const sender = (email: string, provider: string, config: Row | null): string => {
    const id = newId();
    put(t, 'marketing_sender_accounts', { id, email, display_name: email, provider, provider_config: config });
    return id;
  };
  return {
    gmail: sender('gmail-sender@example.test', 'google_workspace', gmailConfig),
    resendA: sender('a-resend@example.test', 'resend', { api_key: keyA }),
    resendB: sender('b-resend@example.test', 'resend', { api_key: keyB }),
    empty: sender('empty-config@example.test', 'resend', {}),
    none: sender('no-config@example.test', 'resend', null),
    gmailConfig,
    keyA,
    keyB,
  };
}

function storedConfig(t: TestDb, id: string): unknown {
  const v = t.run('SELECT provider_config FROM marketing_sender_accounts WHERE id = ?', [id])[0]?.provider_config;
  return typeof v === 'string' ? JSON.parse(v) : v;
}

forEachVariant('mask M2 on sender credentials', (world) => {
  it('credential fields read as the marker for staff, and the service principal reads the stored configuration', async () => {
    const { t, client } = world();
    const s = seedSenders(t);
    const read = async (p: PersonaName): Promise<Record<string, unknown>> =>
      Object.fromEntries(rowsOf(await client.select(P(p), 'marketing_sender_accounts', { columns: ['id', 'provider_config'] })).map((r) => [r.id, r.provider_config]));

    expect(await read('staff')).toEqual({
      [s.gmail]: { refresh_token: MASK_MARKER, api_key: null },
      [s.resendA]: { refresh_token: null, api_key: MASK_MARKER },
      [s.resendB]: { refresh_token: null, api_key: MASK_MARKER },
      [s.empty]: { refresh_token: null, api_key: null },
      [s.none]: null,
    });
    expect(await read('admin')).toEqual(await read('staff'));
    expect((await read('service'))[s.gmail]).toEqual(s.gmailConfig);
    expect((await read('service'))[s.resendA]).toEqual({ api_key: s.keyA });
  });

  it('an embedded sender row shows the masked configuration', async () => {
    const { t, client } = world();
    const s = seedSenders(t);
    const mail = newId();
    put(t, 'inbound_emails', {
      id: mail, message_id: '<embed@example.test>', message_id_sha256: 'e'.repeat(64), mailbox: 'rfq', from_email: 'sender@example.test',
      received_at: '2026-11-01T09:00:00+00:00', sender_account_id: s.gmail,
    });
    const select = { columns: ['id'], embeds: [{ relation: 'marketing_sender_accounts', columns: ['email', 'provider_config'] }], where: [eq('id', mail)] } as const;
    expect(rowsOf(await client.select(P('staff'), 'inbound_emails', select))).toEqual([
      { id: mail, marketing_sender_accounts: { email: 'gmail-sender@example.test', provider_config: { refresh_token: MASK_MARKER, api_key: null } } },
    ]);
    expect(rowsOf(await client.select(P('service'), 'inbound_emails', select))).toEqual([
      { id: mail, marketing_sender_accounts: { email: 'gmail-sender@example.test', provider_config: s.gmailConfig } },
    ]);
  });

  it('filters and ordering on the configuration act on the mask', async () => {
    const { t, client } = world();
    const s = seedSenders(t);
    const ids = async (p: PersonaName, where: FilterSpec[], order = [{ column: 'email' }] as Array<{ column: string; desc?: boolean }>): Promise<unknown[]> =>
      rowsOf(await client.select(P(p), 'marketing_sender_accounts', { columns: ['id'], where, order })).map((r) => r.id);

    expect(await ids('staff', [{ column: 'provider_config', op: 'cs', value: { api_key: s.keyA } }])).toEqual([]);
    expect(await ids('staff', [{ column: 'provider_config', op: 'cs', value: { refresh_token: s.gmailConfig.refresh_token } }])).toEqual([]);
    expect(await ids('staff', [{ column: 'provider_config', op: 'cs', value: { api_key: MASK_MARKER } }])).toEqual([s.resendA, s.resendB]);
    expect(await ids('service', [{ column: 'provider_config', op: 'cs', value: { api_key: s.keyA } }])).toEqual([s.resendA]);

    const byConfig = [{ column: 'provider_config' }, { column: 'email' }];
    const resendOnly = [eq('provider', 'resend'), { column: 'provider_config', op: 'cs', value: { api_key: MASK_MARKER } } as FilterSpec];
    expect(await ids('staff', resendOnly, byConfig)).toEqual([s.resendA, s.resendB]);
    expect(await ids('service', [{ column: 'id', op: 'in', value: [s.resendA, s.resendB] }], byConfig)).toEqual([s.resendB, s.resendA]);
  });

  it('a write carrying the marker is refused and leaves the row unchanged', async () => {
    const { t, client } = world();
    const s = seedSenders(t);
    const marked = { refresh_token: MASK_MARKER };
    expect(await client.update(P('staff'), 'marketing_sender_accounts', { provider_config: marked }, [eq('id', s.gmail)])).toMatchObject(refused(403));
    expect(await client.update(P('staff'), 'marketing_sender_accounts', { provider_config: { nested: { api_key: MASK_MARKER } }, display_name: 'x' }, [eq('id', s.resendA)]))
      .toMatchObject(refused(403));
    expect(await client.insert(P('staff'), 'marketing_sender_accounts', { email: 'new-sender@example.test', display_name: 'New', provider: 'resend', provider_config: { api_key: MASK_MARKER } }))
      .toMatchObject(refused(403));
    expect(storedConfig(t, s.gmail)).toEqual(s.gmailConfig);
    expect(storedConfig(t, s.resendA)).toEqual({ api_key: s.keyA });
    expect(t.run('SELECT display_name FROM marketing_sender_accounts WHERE id = ?', [s.resendA])).toEqual([{ display_name: 'a-resend@example.test' }]);
    expect(t.run('SELECT count(*) AS n FROM marketing_sender_accounts')).toEqual([{ n: 5 }]);
  });

  it('a new API key replaces the stored configuration, and the representation shows the marker', async () => {
    const { t, client } = world();
    const s = seedSenders(t);
    const replacement = runtimeValue('new', 'key');
    const out = await client.update(P('staff'), 'marketing_sender_accounts', { provider_config: { api_key: replacement } }, [eq('id', s.resendA)], { returning: ['id', 'provider_config'] });
    expect(rowsOf(out)).toEqual([{ id: s.resendA, provider_config: { refresh_token: null, api_key: MASK_MARKER } }]);
    expect(storedConfig(t, s.resendA)).toEqual({ api_key: replacement });

    // Other columns of a sender row are written as sent; the configuration is left as stored.
    expect(await client.update(P('staff'), 'marketing_sender_accounts', { display_name: 'Renamed', daily_limit: 50 }, [eq('id', s.gmail)])).toMatchObject({ ok: true });
    expect(storedConfig(t, s.gmail)).toEqual(s.gmailConfig);

    const created = await client.insert(P('staff'), 'marketing_sender_accounts',
      { email: 'created@example.test', display_name: 'Created', provider: 'resend', provider_config: { api_key: replacement } }, { returning: ['provider_config'] });
    expect(rowsOf(created)).toEqual([{ provider_config: { refresh_token: null, api_key: MASK_MARKER } }]);
  });

  it('customers, partners, tenant administrators and anonymous callers read no sender rows', async () => {
    const { t, client } = world();
    const s = seedSenders(t);
    for (const persona of ['anon', 'customer', 'partner', 'tenant_admin'] as const) {
      expect(rowsOf(await client.select(P(persona), 'marketing_sender_accounts', { columns: ['id'] })), persona).toEqual([]);
      expect(rowsOf(await client.select(P(persona), 'marketing_sender_accounts', {
        columns: ['id'], where: [{ column: 'provider_config', op: 'cs', value: { api_key: s.keyA } }],
      })), persona).toEqual([]);
    }
  });
});
