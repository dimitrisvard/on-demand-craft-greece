// Column value guards and mask definitions (PHASE7_SPEC.md §4.6.3, F7-26, F7-28): which principals each guard binds,
// the values it allows on insert and update, which new values the engine pins to the stored value, and the mask list
// with its write behaviour. The request-level behaviour of both is tested in review.test.ts and masks.test.ts.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { emptyContext } from '../../../src/data/policy/context';
import {
  COLUMN_GUARDS, guardsFor, insertAllowed, pinnedOnUpdate, UNIQUE_VALUE_RULES, uniqueValueRulesFor, UNKNOWN_CURRENT, updateAllowed,
  type ColumnGuard,
} from '../../../src/data/policy/guards';
import {
  containsMarker, insertValue, keepOnWriteSql, MASK_MARKER, maskOf, MASKS, masksFor, readColumnSql, refusesWrite,
} from '../../../src/data/policy/masks';
import { SCHEMA } from '../../../src/data/schema.generated';
import type { AuthContext } from '../../../src/data/types';
import { openTestDb, type TestDb } from './harness/sqlite';
import { fixedId, newId, put, seedBase } from './harness/world';

const NOW = '2026-12-06T12:00:00+00:00';
const ACCOUNT_EMAIL = 'Account@Example.test';

function signedIn(over: Partial<AuthContext> = {}): AuthContext {
  const base = emptyContext({ kind: 'user', uid: fixedId(60, 1), email: ACCOUNT_EMAIL, sessionId: fixedId(60, 2) }, NOW);
  return { ...base, ...over };
}

const ANON = emptyContext({ kind: 'anon' }, NOW);
const SERVICE = emptyContext({ kind: 'service' }, NOW);
const CUSTOMER = signedIn({ customerIds: [fixedId(61, 1)] });
const PARTNER = signedIn({ partner: true, partnerIds: [fixedId(62, 1)] });
const STAFF = signedIn({ staff: true });
const ADMIN = signedIn({ staff: true, admin: true });
const TENANT_ADMIN = signedIn({ tenantAdminIds: [fixedId(63, 1)], tenantIds: [fixedId(63, 1)] });

function guardOf(table: string, column: string): ColumnGuard {
  const g = COLUMN_GUARDS[table]?.find((x) => x.column === column);
  if (g === undefined) throw new Error(`no guard ${table}.${column}`);
  return g;
}

const columnsOf = (gs: readonly ColumnGuard[]): string[] => gs.map((g) => g.column);

describe('COLUMN_GUARDS', () => {
  it('guards exactly the columns of the access model, each an existing column, in schema order', () => {
    expect(Object.fromEntries(Object.entries(COLUMN_GUARDS).map(([t, gs]) => [t, columnsOf(gs)]))).toEqual({
      rfqs: ['id', 'total_amount', 'currency', 'status', 'parts_details', 'rfq_number', 'shipping_cost', 'source', 'inbound_email_id', 'quality_docs'],
      rfq_files: ['source', 'r2_key', 'sha256'],
      customers: ['email', 'user_id'],
      orders: ['customer_id', 'rfq_id', 'total_amount', 'currency', 'po_number', 'from_rfq_number', 'tenant_id', 'shipping_status', 'carrier', 'tracking_number', 'shipped_at', 'delivered_at', 'sale_net', 'sale_vat_rule', 'sale_vat_rate', 'sale_vat_amount'],
      app_settings: ['is_secret'],
    });
    for (const [table, gs] of Object.entries(COLUMN_GUARDS)) {
      const names = SCHEMA.tables[table].columns.map((c) => c.name);
      const positions = gs.map((g) => names.indexOf(g.column));
      expect(positions.every((p) => p >= 0), table).toBe(true);
      expect([...positions].sort((a, b) => a - b), table).toEqual(positions);
    }
  });

  it('bind every principal except the service principal and holders of an exempt class', () => {
    expect(guardsFor('rfqs', SERVICE)).toEqual([]);
    const customerRfqGuards = ['id', 'total_amount', 'currency', 'status', 'parts_details', 'rfq_number', 'shipping_cost', 'source', 'inbound_email_id', 'quality_docs'];
    expect(columnsOf(guardsFor('rfqs', ANON))).toEqual(customerRfqGuards);
    expect(columnsOf(guardsFor('rfqs', CUSTOMER))).toEqual(customerRfqGuards);
    expect(columnsOf(guardsFor('rfqs', STAFF))).toEqual(['id', 'source', 'inbound_email_id']);
    expect(columnsOf(guardsFor('rfqs', ADMIN))).toEqual(['id', 'source', 'inbound_email_id']);
    expect(columnsOf(guardsFor('rfqs', TENANT_ADMIN))).toEqual(['id', 'source', 'inbound_email_id']);
    expect(columnsOf(guardsFor('rfq_files', STAFF))).toEqual(['source', 'r2_key', 'sha256']);
    expect(columnsOf(guardsFor('orders', PARTNER))).toEqual(['customer_id', 'rfq_id', 'total_amount', 'currency', 'po_number', 'from_rfq_number', 'tenant_id', 'shipping_status', 'carrier', 'tracking_number', 'shipped_at', 'delivered_at', 'sale_net', 'sale_vat_rule', 'sale_vat_rate', 'sale_vat_amount']);
    // The delivery state goes through a function only (roadmap WP 4.4), for staff as well.
    for (const p of [STAFF, ADMIN, TENANT_ADMIN]) expect(columnsOf(guardsFor('orders', p))).toEqual(['shipping_status', 'carrier', 'tracking_number', 'shipped_at', 'delivered_at']);
    expect(columnsOf(guardsFor('customers', CUSTOMER))).toEqual(['email', 'user_id']);
    expect(columnsOf(guardsFor('customers', PARTNER))).toEqual(['email', 'user_id']);
    expect(columnsOf(guardsFor('customers', TENANT_ADMIN))).toEqual(['user_id']);
    expect(guardsFor('customers', STAFF)).toEqual([]);
    expect(guardsFor('customers', ADMIN)).toEqual([]);
    expect(columnsOf(guardsFor('app_settings', ADMIN))).toEqual(['is_secret']);
    expect(guardsFor('articles', CUSTOMER)).toEqual([]);
    expect(guardsFor('__proto__', CUSTOMER)).toEqual([]);
  });
});

describe('insert values', () => {
  it('the source of an RFQ or a file is absent, web, or manual for staff only', () => {
    for (const table of ['rfqs', 'rfq_files']) {
      const g = guardOf(table, 'source');
      expect([undefined, 'web', 'manual', 'email', null, 'WEB'].map((v) => insertAllowed(g, v, CUSTOMER)), table)
        .toEqual([true, true, false, false, false, false]);
      expect(insertAllowed(g, 'manual', STAFF), table).toBe(true);
      expect(insertAllowed(g, 'email', STAFF), table).toBe(false);
    }
  });

  it('agent columns and the RFQ number are absent or null', () => {
    for (const [table, column] of [['rfqs', 'inbound_email_id'], ['rfq_files', 'r2_key'], ['rfq_files', 'sha256'], ['rfqs', 'rfq_number']] as const) {
      const g = guardOf(table, column);
      expect([undefined, null, 'x', '', 0].map((v) => insertAllowed(g, v, CUSTOMER)), `${table}.${column}`).toEqual([true, true, false, false, false]);
    }
  });

  it('a new customer row is linked to no account or to the caller\'s own account only', () => {
    const g = guardOf('customers', 'user_id');
    const own = fixedId(60, 1);
    for (const ctx of [CUSTOMER, TENANT_ADMIN]) {
      expect([undefined, null, own, own.toUpperCase(), fixedId(60, 9), ''].map((v) => insertAllowed(g, v, ctx)))
        .toEqual([true, true, true, true, false, false]);
    }
    expect(insertAllowed(g, fixedId(60, 9), ANON)).toBe(false);
    expect(insertAllowed(g, null, ANON)).toBe(true);
  });

  it('the insert rules, not a guard, decide customer e-mails, order columns, the protection flag and a new RFQ\'s id', () => {
    for (const [table, column] of [['customers', 'email'], ['orders', 'total_amount'], ['orders', 'customer_id'], ['app_settings', 'is_secret'], ['rfqs', 'id']] as const) {
      expect(insertAllowed(guardOf(table, column), 'anything', CUSTOMER), `${table}.${column}`).toBe(true);
    }
  });
});

describe('update values', () => {
  const sameNumber = (a: unknown, b: unknown): boolean => Number(a) === Number(b);

  it('an unchanged column is accepted and any other value refused; equality is the caller\'s stored-form comparison', () => {
    const amount = guardOf('orders', 'total_amount');
    expect(updateAllowed(amount, '12.30', 12.3, PARTNER, sameNumber)).toBe(true);
    expect(updateAllowed(amount, 20, 12.3, PARTNER, sameNumber)).toBe(false);
    const source = guardOf('rfqs', 'source');
    expect(updateAllowed(source, 'web', 'web', CUSTOMER)).toBe(true);
    expect(updateAllowed(source, 'manual', 'web', CUSTOMER)).toBe(false);
    expect(updateAllowed(guardOf('rfqs', 'inbound_email_id'), null, null, CUSTOMER)).toBe(true);
    expect(updateAllowed(guardOf('rfqs', 'inbound_email_id'), fixedId(64, 1), null, CUSTOMER)).toBe(false);
    expect(updateAllowed(source, 'web', UNKNOWN_CURRENT, CUSTOMER)).toBe(false);
  });

  it('an RFQ keeps its id, for staff and tenant administrators too; the same id is pinned in the write', () => {
    const g = guardOf('rfqs', 'id');
    expect(g.exempt).toEqual([]);
    const own = fixedId(64, 3);
    for (const ctx of [CUSTOMER, STAFF, ADMIN, TENANT_ADMIN]) {
      expect(updateAllowed(g, own, own, ctx)).toBe(true);
      expect(updateAllowed(g, fixedId(64, 4), own, ctx)).toBe(false);
      expect(updateAllowed(g, own, UNKNOWN_CURRENT, ctx)).toBe(false);
      expect(pinnedOnUpdate(g, own, ctx)).toBe(true);
    }
  });

  it('a customer row\'s e-mail stays as stored or becomes the account\'s own address, ignoring case', () => {
    const g = guardOf('customers', 'email');
    expect(updateAllowed(g, 'stored@example.test', 'stored@example.test', CUSTOMER)).toBe(true);
    expect(updateAllowed(g, 'account@example.test', 'stored@example.test', CUSTOMER)).toBe(true);
    expect(updateAllowed(g, 'ACCOUNT@EXAMPLE.TEST', 'stored@example.test', CUSTOMER)).toBe(true);
    expect(updateAllowed(g, 'someone@example.test', 'stored@example.test', CUSTOMER)).toBe(false);
    expect(updateAllowed(g, null, 'stored@example.test', CUSTOMER)).toBe(false);
    expect(updateAllowed(g, '', 'stored@example.test', signedIn({ email: '' }))).toBe(false);
    expect(updateAllowed(g, 'someone@example.test', 'stored@example.test', signedIn({ email: null }))).toBe(false);
  });

  it('the account of a customer row stays as stored, also when the new value is the caller\'s own account', () => {
    const g = guardOf('customers', 'user_id');
    const own = fixedId(60, 1);
    const other = fixedId(60, 9);
    expect(updateAllowed(g, other, other, TENANT_ADMIN)).toBe(true);
    expect(updateAllowed(g, null, null, TENANT_ADMIN)).toBe(true);
    expect(updateAllowed(g, own, null, TENANT_ADMIN)).toBe(false);
    expect(updateAllowed(g, own, other, TENANT_ADMIN)).toBe(false);
    expect(updateAllowed(g, null, own, CUSTOMER)).toBe(false);
    expect(updateAllowed(g, own, UNKNOWN_CURRENT, CUSTOMER)).toBe(false);
  });

  it('protection of a setting may only be switched on', () => {
    const g = guardOf('app_settings', 'is_secret');
    expect(updateAllowed(g, true, 0, ADMIN)).toBe(true);
    expect(updateAllowed(g, true, 1, ADMIN)).toBe(true);
    expect(updateAllowed(g, 'true', 1, ADMIN)).toBe(true);
    expect(updateAllowed(g, false, 0, ADMIN)).toBe(true);
    expect(updateAllowed(g, 'f', 0, ADMIN)).toBe(true);
    expect(updateAllowed(g, false, 1, ADMIN)).toBe(false);
    expect(updateAllowed(g, 'off', 1, ADMIN)).toBe(false);
    expect(updateAllowed(g, null, 1, ADMIN)).toBe(false);
    expect(updateAllowed(g, 'maybe', 0, ADMIN)).toBe(false);
  });

  it('a new value allowed only when it equals the stored one is pinned to it in the write', () => {
    expect(pinnedOnUpdate(guardOf('orders', 'rfq_id'), fixedId(64, 2), PARTNER)).toBe(true);
    expect(pinnedOnUpdate(guardOf('rfqs', 'source'), 'web', CUSTOMER)).toBe(true);
    expect(pinnedOnUpdate(guardOf('customers', 'email'), 'account@example.test', CUSTOMER)).toBe(false);
    expect(pinnedOnUpdate(guardOf('customers', 'email'), 'other@example.test', CUSTOMER)).toBe(true);
    expect(pinnedOnUpdate(guardOf('customers', 'user_id'), fixedId(60, 1), TENANT_ADMIN)).toBe(true);
    expect(pinnedOnUpdate(guardOf('customers', 'user_id'), null, TENANT_ADMIN)).toBe(true);
    expect(pinnedOnUpdate(guardOf('app_settings', 'is_secret'), true, ADMIN)).toBe(false);
    expect(pinnedOnUpdate(guardOf('app_settings', 'is_secret'), false, ADMIN)).toBe(true);
  });
});

describe('UNIQUE_VALUE_RULES', () => {
  it('rfqs.rfq_number is held by one RFQ, for every principal but the service principal (staff and tenant administrators included)', () => {
    expect(Object.fromEntries(Object.entries(UNIQUE_VALUE_RULES).map(([t, rs]) => [t, rs.map((r) => [r.column, r.constraint])]))).toEqual({
      rfqs: [['rfq_number', 'rfqs_rfq_number_key']],
    });
    expect(uniqueValueRulesFor('rfqs', SERVICE)).toEqual([]);
    for (const ctx of [ANON, CUSTOMER, PARTNER, STAFF, ADMIN, TENANT_ADMIN]) {
      expect(uniqueValueRulesFor('rfqs', ctx).map((r) => r.column)).toEqual(['rfq_number']);
    }
    expect(uniqueValueRulesFor('orders', STAFF)).toEqual([]);
  });

  it('the taken clause: another RFQ with the same number (exact), or another RFQ whose id is the number in any letter case', () => {
    let t: TestDb | null = openTestDb();
    try {
      seedBase(t);
      const [a, b, c] = [fixedId(64, 10), fixedId(64, 11), 'abcdef12-3456-4789-8abc-def012345679'];
      put(t, 'rfqs', { id: a, company_name: 'A', rfq_number: 'RFQ-01012026-1' });
      put(t, 'rfqs', { id: b, company_name: 'B', rfq_number: 'RFQ-01012026-2' });
      put(t, 'rfqs', { id: c, company_name: 'C', rfq_number: null });
      const rule = UNIQUE_VALUE_RULES.rfqs[0];
      expect(rule.taken('r')).not.toContain('?');
      const taken = (id: string, number: string | null): boolean => {
        t!.run('UPDATE rfqs SET rfq_number = ? WHERE id = ?', [number, id]);
        return t!.run(`SELECT ${rule.taken('r')} AS x FROM rfqs r WHERE r.id = ?`, [id])[0].x === 1;
      };
      expect(taken(a, 'RFQ-01012026-2')).toBe(true);
      expect(taken(a, 'rfq-01012026-2')).toBe(false);
      expect(taken(a, c)).toBe(true);
      expect(taken(a, c.toUpperCase())).toBe(true);
      expect(taken(a, a)).toBe(false);
      expect(taken(a, null)).toBe(false);
      expect(taken(c, 'RFQ-01012026-9')).toBe(false);
      // An empty number counts as no number, as NULL: another RFQ's '' does not take it.
      t.run('UPDATE rfqs SET rfq_number = ? WHERE id = ?', ['', b]);
      expect(taken(a, '')).toBe(false);
      expect(taken(a, 'RFQ-01012026-8')).toBe(false);
      expect(taken(a, 'RFQ-01012026-9')).toBe(true);
    } finally {
      t?.close();
      t = null;
    }
  });
});

describe('MASKS', () => {
  let t: TestDb;
  beforeAll(() => {
    t = openTestDb();
  });
  afterAll(() => t.close());

  it('masks the protected setting value (keep on write) and the sender configuration (refuse on write)', () => {
    expect(Object.fromEntries(Object.entries(MASKS).map(([table, cols]) => [table, Object.keys(cols)]))).toEqual({
      app_settings: ['value'],
      marketing_sender_accounts: ['provider_config'],
    });
    expect(MASKS.app_settings.value).toMatchObject({ marker: MASK_MARKER, onWrite: 'keep' });
    expect(MASKS.app_settings.value.protectedRow?.('r')).toBe('r.is_secret = 1');
    expect(MASKS.marketing_sender_accounts.provider_config).toMatchObject({ marker: MASK_MARKER, onWrite: 'refuse' });
    expect(MASKS.marketing_sender_accounts.provider_config.protectedRow).toBeUndefined();
    for (const [table, cols] of Object.entries(MASKS)) {
      for (const column of Object.keys(cols)) expect(SCHEMA.tables[table].columns.some((c) => c.name === column), `${table}.${column}`).toBe(true);
    }
  });

  it('apply to every principal except the service principal', () => {
    expect(masksFor('app_settings', SERVICE)).toEqual({});
    expect(maskOf('app_settings', 'value', SERVICE)).toBeNull();
    expect(readColumnSql('app_settings', 'value', SERVICE, 'r')).toBe('r.value');
    for (const ctx of [ANON, CUSTOMER, STAFF, ADMIN]) {
      expect(maskOf('app_settings', 'value', ctx)).toBe(MASKS.app_settings.value);
      expect(readColumnSql('app_settings', 'value', ctx, 'r')).toBe(`(${MASKS.app_settings.value.expr('r')})`);
    }
    expect(maskOf('app_settings', 'key', ADMIN)).toBeNull();
    expect(maskOf('articles', 'content', ADMIN)).toBeNull();
    expect(maskOf('__proto__', 'value', ADMIN)).toBeNull();
  });

  it('the mask expressions show the marker for stored protected values and nothing else, in SQL', () => {
    put(t, 'app_settings', { id: newId(), key: 'k_secret', value: 'v', is_secret: true });
    put(t, 'app_settings', { id: newId(), key: 'k_empty', value: '', is_secret: true });
    put(t, 'app_settings', { id: newId(), key: 'k_null', value: null, is_secret: true });
    put(t, 'app_settings', { id: newId(), key: 'k_plain', value: 'plain', is_secret: false });
    put(t, 'app_settings', { id: newId(), key: 'k_unset', value: 'unset' });
    expect(t.run(`SELECT key, ${readColumnSql('app_settings', 'value', ADMIN, 'r')} AS v FROM app_settings r ORDER BY key`)).toEqual([
      { key: 'k_empty', v: '' }, { key: 'k_null', v: null }, { key: 'k_plain', v: 'plain' }, { key: 'k_secret', v: MASK_MARKER }, { key: 'k_unset', v: 'unset' },
    ]);

    const sender = (email: string, config: unknown): void => {
      put(t, 'marketing_sender_accounts', { id: newId(), email, display_name: email, provider: 'resend', provider_config: config });
    };
    sender('a@example.test', { refresh_token: 'r', access_token: 'a', api_key: 'k', other: 1 });
    sender('b@example.test', { refresh_token: null, scope: 's' });
    sender('c@example.test', null);
    expect(t.run(`SELECT email, ${readColumnSql('marketing_sender_accounts', 'provider_config', STAFF, 's')} AS v FROM marketing_sender_accounts s ORDER BY email`))
      .toEqual([
        { email: 'a@example.test', v: JSON.stringify({ refresh_token: MASK_MARKER, api_key: MASK_MARKER }) },
        { email: 'b@example.test', v: JSON.stringify({ refresh_token: null, api_key: null }) },
        { email: 'c@example.test', v: null },
      ]);
    t.run('DELETE FROM app_settings');
    t.run('DELETE FROM marketing_sender_accounts');
  });
});

describe('mask write helpers', () => {
  let t: TestDb;
  beforeAll(() => {
    t = openTestDb();
  });
  afterAll(() => t.close());

  it('find the marker anywhere in a written value', () => {
    expect(containsMarker(MASK_MARKER)).toBe(true);
    expect(containsMarker(`x${MASK_MARKER}y`)).toBe(true);
    expect(containsMarker({ a: { b: [1, MASK_MARKER] } })).toBe(true);
    expect(containsMarker({ [MASK_MARKER]: 1 })).toBe(true);
    expect(containsMarker({ api_key: 'k' })).toBe(false);
    expect(containsMarker(null)).toBe(false);
    expect(containsMarker(42)).toBe(false);
  });

  it('a refusing mask refuses the marker; a keeping mask does not refuse', () => {
    expect(refusesWrite(MASKS.marketing_sender_accounts.provider_config, { refresh_token: MASK_MARKER })).toBe(true);
    expect(refusesWrite(MASKS.marketing_sender_accounts.provider_config, { api_key: 'k' })).toBe(false);
    expect(refusesWrite(MASKS.app_settings.value, MASK_MARKER)).toBe(false);
  });

  it('a new row given the marker of a keeping mask stores null', () => {
    expect(insertValue(MASKS.app_settings.value, MASK_MARKER)).toBeNull();
    expect(insertValue(MASKS.app_settings.value, 'v')).toBe('v');
    expect(insertValue(MASKS.app_settings.value, '')).toBe('');
    expect(insertValue(MASKS.marketing_sender_accounts.provider_config, { api_key: 'k' })).toEqual({ api_key: 'k' });
  });

  it('the keep rule writes a new value and keeps a stored protected value for null, empty and the marker', () => {
    const m = MASKS.app_settings.value;
    put(t, 'app_settings', { id: newId(), key: 'p', value: 'stored', is_secret: true });
    put(t, 'app_settings', { id: newId(), key: 'q', value: 'plain', is_secret: false });
    const set = keepOnWriteSql(m, 'r', 'value', '?');
    expect(set.split('?').length - 1).toBe(3);
    const write = (key: string, v: string | null): unknown => {
      t.run(`UPDATE app_settings AS r SET value = ${set} WHERE r.key = ?`, [v, v, v, key]);
      return t.run('SELECT value FROM app_settings WHERE key = ?', [key])[0].value;
    };
    expect(write('p', null)).toBe('stored');
    expect(write('p', '')).toBe('stored');
    expect(write('p', MASK_MARKER)).toBe('stored');
    expect(write('p', 'new')).toBe('new');
    expect(write('q', '')).toBe('');
    expect(write('q', null)).toBeNull();
    expect(keepOnWriteSql(MASKS.marketing_sender_accounts.provider_config, 'r', 'provider_config', '?')).toBe('?');
  });
});

