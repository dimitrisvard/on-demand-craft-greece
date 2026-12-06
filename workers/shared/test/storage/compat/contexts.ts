// Auth contexts of every principal class for the storage-surface tests (synthetic ids only).

import type { AuthContext, DataPrincipal } from '../../../src/data/types';

export const IDS = {
  customerUser: '11111111-1111-4111-8111-111111111111',
  partnerUser: '22222222-2222-4222-8222-222222222222',
  staffUser: '33333333-3333-4333-8333-333333333333',
  adminUser: '44444444-4444-4444-8444-444444444444',
  superAdminUser: '55555555-5555-4555-8555-555555555555',
  tenantAdminUser: '66666666-6666-4666-8666-666666666666',
  customer: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  partner: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  tenantA: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  tenantB: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  session: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
} as const;

const NOW = '2026-12-06T10:00:00+00:00';

function base(principal: DataPrincipal): AuthContext {
  return {
    principal,
    uid: principal.kind === 'user' ? principal.uid : null,
    email: principal.kind === 'user' ? principal.email : null,
    roles: [],
    staff: false,
    admin: false,
    superAdmin: false,
    partner: false,
    customerIds: [],
    partnerIds: [],
    tenantIds: [],
    tenantAdminIds: [],
    now: NOW,
  };
}

function user(uid: string, email: string): DataPrincipal {
  return { kind: 'user', uid, email, sessionId: IDS.session };
}

export type ClassName = 'service' | 'anon' | 'customer' | 'partner' | 'staff' | 'admin' | 'super_admin' | 'tenant_admin';

export const CONTEXTS: Readonly<Record<ClassName, AuthContext>> = {
  service: base({ kind: 'service' }),
  anon: base({ kind: 'anon' }),
  customer: { ...base(user(IDS.customerUser, 'customer@example.test')), roles: ['customer'], customerIds: [IDS.customer] },
  partner: { ...base(user(IDS.partnerUser, 'partner@example.test')), roles: ['partner_seller'], partner: true, partnerIds: [IDS.partner] },
  staff: { ...base(user(IDS.staffUser, 'staff@example.test')), roles: ['sales_rep'], staff: true },
  admin: { ...base(user(IDS.adminUser, 'admin@example.test')), roles: ['admin'], staff: true, admin: true },
  super_admin: { ...base(user(IDS.superAdminUser, 'root@example.test')), staff: true, admin: true, superAdmin: true, tenantIds: [IDS.tenantA, IDS.tenantB] },
  tenant_admin: { ...base(user(IDS.tenantAdminUser, 'tenant@example.test')), roles: ['customer'], tenantIds: [IDS.tenantA], tenantAdminIds: [IDS.tenantA] },
};

export const CLASS_NAMES = Object.keys(CONTEXTS) as ClassName[];
