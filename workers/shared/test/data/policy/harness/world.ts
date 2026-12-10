// The seeded world of the policy suite: one persona per policy class, the tenants, accounts, roles and partner rows
// they need, and a row writer that fills the NOT NULL columns a fixture does not care about. Every value is
// synthetic; addresses use the reserved example.test domain.

import { DEFAULT_TENANT_ID } from '../../../../src/data/constants';
import { SCHEMA } from '../../../../src/data/schema.generated';
import type { ColumnMeta, DataPrincipal, SqlValue } from '../../../../src/data/types';
import { canonicalOf, encodeFor } from './mini-engine';
import type { Row } from './client';
import type { TestDb } from './sqlite';

/** The request time of every policy test. */
export const NOW = new Date('2026-12-06T12:00:00.000Z');
export const clock = (): Date => NOW;

/** Canonical timestamp `minutes` before NOW. */
export function minutesAgo(minutes: number): string {
  return canonicalOf(new Date(NOW.getTime() - minutes * 60_000));
}

/** A timestamp well outside every time window of the rules. */
export const LONG_AGO = '2026-11-01T09:00:00+00:00';

/** A fixed, valid, lower-case UUID per (group, n). */
export function fixedId(group: number, n: number): string {
  return `${group.toString(16).padStart(8, '0')}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

export const IDS = {
  T_DEF: DEFAULT_TENANT_ID,
  T_OTHER: fixedId(1, 2),
  T_INACTIVE: fixedId(1, 3),
  U_CUST: fixedId(2, 1),
  U_PART: fixedId(2, 2),
  U_STAFF: fixedId(2, 3),
  U_ADMIN: fixedId(2, 4),
  U_SUPER: fixedId(2, 5),
  U_TADM: fixedId(2, 6),
  U_X: fixedId(2, 7),
  U_Y: fixedId(2, 8),
  U_Z: fixedId(2, 9),
  R_CUST: fixedId(3, 1),
  R_PART: fixedId(3, 2),
  R_STAFF: fixedId(3, 3),
  R_ADMIN: fixedId(3, 4),
  R_TADM: fixedId(3, 6),
  R_X: fixedId(3, 7),
  UT_SUPER: fixedId(4, 5),
  UT_TADM: fixedId(4, 6),
  PP_OWN: fixedId(5, 1),
  PP_OTHER: fixedId(5, 2),
} as const;

export const EMAILS = {
  customer: 'customer@example.test',
  partner: 'partner@example.test',
  staff: 'staff@example.test',
  admin: 'admin@example.test',
  super_admin: 'super-admin@example.test',
  tenant_admin: 'tenant-admin@example.test',
  x: 'x@example.test',
  y: 'y@example.test',
  service: 'service-target@example.test',
} as const;

export type PersonaName = 'anon' | 'customer' | 'partner' | 'staff' | 'admin' | 'super_admin' | 'tenant_admin' | 'service';

export const PERSONA_NAMES: readonly PersonaName[] = ['anon', 'customer', 'partner', 'staff', 'admin', 'super_admin', 'tenant_admin', 'service'];

/** The account a persona acts as: its id and e-mail (the service persona writes rows for a spare account). */
export interface Actor { uid: string | null; email: string | null }

export interface Persona { name: PersonaName; principal: DataPrincipal; actor: Actor }

function user(name: PersonaName, uid: string, email: string): Persona {
  return { name, principal: { kind: 'user', uid, email, sessionId: fixedId(9, Number.parseInt(uid.slice(-2), 16)) }, actor: { uid, email } };
}

export const PERSONAS: Readonly<Record<PersonaName, Persona>> = {
  anon: { name: 'anon', principal: { kind: 'anon' }, actor: { uid: null, email: null } },
  customer: user('customer', IDS.U_CUST, EMAILS.customer),
  partner: user('partner', IDS.U_PART, EMAILS.partner),
  staff: user('staff', IDS.U_STAFF, EMAILS.staff),
  admin: user('admin', IDS.U_ADMIN, EMAILS.admin),
  super_admin: user('super_admin', IDS.U_SUPER, EMAILS.super_admin),
  tenant_admin: user('tenant_admin', IDS.U_TADM, EMAILS.tenant_admin),
  service: { name: 'service', principal: { kind: 'service' }, actor: { uid: IDS.U_Z, email: EMAILS.service } },
};

let seq = 0;

/** A fresh synthetic UUID for fixture rows (distinct from the fixed ids). */
export function newId(): string {
  seq += 1;
  return fixedId(0xf0, seq);
}

function filler(col: ColumnMeta): unknown {
  switch (col.kind) {
    case 'uuid':
      return newId();
    case 'text':
      return 'x';
    case 'int':
    case 'bigint':
    case 'real':
      return 1;
    case 'bool':
      return false;
    case 'timestamptz':
      return LONG_AGO;
    case 'date':
      return '2026-11-01';
    case 'time':
      return '09:00:00';
    case 'json':
      return {};
    case 'text_array':
    case 'int_array':
    case 'uuid_array':
      return [];
    case 'enum':
      return col.enumValues?.[0] ?? 'x';
  }
}

/**
 * Inserts one row directly (no policy, no hook). NOT NULL columns without a default that the fixture leaves out get a
 * synthetic value; the row's primary key (as given or filled) is returned as the key tuple.
 */
export function put(t: TestDb, table: string, row: Row): Row {
  const m = SCHEMA.tables[table];
  if (m === undefined) throw new Error(`fixture: unknown table ${table}`);
  const full: Row = { ...row };
  for (const col of m.columns) {
    if (full[col.name] !== undefined) continue;
    if (!col.nullable && col.default === null) full[col.name] = filler(col);
  }
  const cols = Object.keys(full);
  const params: SqlValue[] = cols.map((c) => {
    const col = m.columns.find((x) => x.name === c);
    if (col === undefined) throw new Error(`fixture: unknown column ${table}.${c}`);
    return encodeFor(col, full[c]);
  });
  t.run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, params);
  return full;
}

/** The tenants, accounts, roles, tenant roles and partner rows every scenario starts from. */
export function seedBase(t: TestDb): void {
  put(t, 'tenants', { id: IDS.T_DEF, slug: 'default', name: 'Default tenant', is_active: true });
  put(t, 'tenants', { id: IDS.T_OTHER, slug: 'other', name: 'Other tenant', is_active: true });
  put(t, 'tenants', { id: IDS.T_INACTIVE, slug: 'inactive', name: 'Inactive tenant', is_active: false });

  const accounts: Array<[string, string]> = [
    [IDS.U_CUST, EMAILS.customer], [IDS.U_PART, EMAILS.partner], [IDS.U_STAFF, EMAILS.staff], [IDS.U_ADMIN, EMAILS.admin],
    [IDS.U_SUPER, EMAILS.super_admin], [IDS.U_TADM, EMAILS.tenant_admin], [IDS.U_X, EMAILS.x], [IDS.U_Y, EMAILS.y],
    [IDS.U_Z, EMAILS.service],
  ];
  for (const [id, email] of accounts) put(t, 'auth_users', { id, email });

  const roles: Array<[string, string, string]> = [
    [IDS.R_CUST, IDS.U_CUST, 'customer'], [IDS.R_PART, IDS.U_PART, 'partner_seller'], [IDS.R_STAFF, IDS.U_STAFF, 'sales_rep'],
    [IDS.R_ADMIN, IDS.U_ADMIN, 'admin'], [IDS.R_TADM, IDS.U_TADM, 'customer'], [IDS.R_X, IDS.U_X, 'customer'],
  ];
  for (const [id, uid, role] of roles) put(t, 'user_roles', { id, user_id: uid, role, created_at: LONG_AGO });

  put(t, 'user_tenant_roles', { id: IDS.UT_SUPER, user_id: IDS.U_SUPER, tenant_id: IDS.T_DEF, role: 'super_admin', created_at: LONG_AGO });
  put(t, 'user_tenant_roles', { id: IDS.UT_TADM, user_id: IDS.U_TADM, tenant_id: IDS.T_OTHER, role: 'tenant_admin', created_at: LONG_AGO });

  // The partner row carries the partner's address in another letter case: matching ignores case.
  put(t, 'production_partners', { id: IDS.PP_OWN, company_name: 'Own Works', contact_name: 'Own', email: 'Partner@Example.test', tenant_id: IDS.T_DEF, created_at: LONG_AGO });
  put(t, 'production_partners', { id: IDS.PP_OTHER, company_name: 'Other Works', contact_name: 'Other', email: 'other-partner@example.test', tenant_id: IDS.T_DEF, created_at: LONG_AGO });

  put(t, '_sequences', { name: 'feature_flags_rev', value: 0 });
}
