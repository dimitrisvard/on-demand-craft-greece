// The storage surface on the real engine, the generated schema and the row policies over the T1 SQLite driver
// (PHASE7_SPEC.md §4.10.1 with §4.6.2): which rfq-files objects a customer, a partner, a staff member and a tenant
// admin may read follows from the rfq_files rows each may select, plus the path rule; tenant buckets follow the
// tenants rows each caller may select (an inactive tenant is hidden from everyone but super_admin and its tenant
// admin). Synthetic rows only.

import { beforeEach, describe, expect, it } from 'vitest';
import { createEngine, type DataEngine } from '../../../../shared/src/data/engine';
import type { DataPrincipal } from '../../../../shared/src/data/types';
import { createSqliteDriver, type SqliteD1 } from '../../../../shared/test/helpers/sqlite-driver';
import { createMemoryR2, type MemoryR2 } from '../../../../shared/test/storage/compat/memory-r2';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { handleStorage } from '../../../src/data-plane/storage/router';
import { opsEnv } from '../../helpers/ops';

const U = {
  customer: '11111111-1111-4111-8111-111111111111',
  other: '77777777-7777-4777-8777-777777777777',
  partner: '22222222-2222-4222-8222-222222222222',
  staff: '33333333-3333-4333-8333-333333333333',
  tenantAdmin: '66666666-6666-4666-8666-666666666666',
  superAdmin: '55555555-5555-4555-8555-555555555555',
};
const SESSION = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const CUSTOMER_ROW = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_ROW = 'abababab-abab-4bab-8bab-abababababab';
const PARTNER_ROW = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TENANT_B = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TENANT_C = 'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd';
const RFQ_OWN = '0f0e0d0c-0b0a-4909-8807-060504030201';
const RFQ_OTHER = '1a1b1c1d-1e1f-4a2b-8c2d-2e2f30313233';
const ORDER = '2a2b2c2d-2e2f-4a3b-8c3d-3e3f40414243';

const EMAIL = (name: string) => `${name}@example.test`;

const FIXTURES = `
INSERT INTO auth_users (id, email, encrypted_password) VALUES
  ('${U.customer}', '${EMAIL('customer')}', 'x'), ('${U.other}', '${EMAIL('other')}', 'x'),
  ('${U.partner}', '${EMAIL('partner')}', 'x'), ('${U.staff}', '${EMAIL('staff')}', 'x'),
  ('${U.tenantAdmin}', '${EMAIL('tenant')}', 'x'), ('${U.superAdmin}', '${EMAIL('root')}', 'x');
INSERT INTO user_roles (user_id, role) VALUES
  ('${U.customer}', 'customer'), ('${U.other}', 'customer'), ('${U.partner}', 'partner_seller'),
  ('${U.staff}', 'sales_rep'), ('${U.tenantAdmin}', 'customer');
INSERT INTO tenants (id, slug, name, is_active) VALUES
  ('${TENANT_A}', 'alpha', 'Alpha', 1), ('${TENANT_B}', 'beta', 'Beta', 1), ('${TENANT_C}', 'gamma', 'Gamma', 0);
INSERT INTO user_tenant_roles (user_id, tenant_id, role) VALUES ('${U.tenantAdmin}', '${TENANT_A}', 'tenant_admin'),
  ('${U.tenantAdmin}', '${TENANT_C}', 'tenant_admin'), ('${U.superAdmin}', '${TENANT_A}', 'super_admin');
INSERT INTO customers (id, user_id, email) VALUES ('${CUSTOMER_ROW}', '${U.customer}', '${EMAIL('customer')}'),
  ('${OTHER_ROW}', '${U.other}', '${EMAIL('other')}');
INSERT INTO production_partners (id, company_name, contact_name, email) VALUES ('${PARTNER_ROW}', 'Partner Ltd', 'P', '${EMAIL('partner')}');
INSERT INTO rfqs (id, company_name, customer_id, rfq_number, parts_details) VALUES
  ('${RFQ_OWN}', 'Own Ltd', '${CUSTOMER_ROW}', 'RFQ-01122026-1', '[{"id":"part-1"}]'),
  ('${RFQ_OTHER}', 'Other Ltd', '${OTHER_ROW}', 'RFQ-01122026-2', '[{"id":"part-1"}]');
INSERT INTO orders (id, title, rfq_id, customer_id, partner_id, status) VALUES
  ('${ORDER}', 'Order', '${RFQ_OWN}', '${CUSTOMER_ROW}', '${PARTNER_ROW}', 'in_production');
INSERT INTO rfq_files (rfq_id, part_id, file_name, file_path, file_type, file_size) VALUES
  ('${RFQ_OWN}', 'part-1', 'drawing.pdf', 'RFQ-01122026-1/part-1/drawing.pdf', 'application/pdf', 8),
  ('${RFQ_OWN}', NULL, 'model.step', '${RFQ_OWN}/part-2/model.step', 'application/step', 13),
  ('${RFQ_OTHER}', 'part-1', 'other.pdf', 'RFQ-01122026-2/part-1/other.pdf', 'application/pdf', 10),
  ('${RFQ_OWN}', 'part-1', 'borrowed.pdf', 'RFQ-01122026-2/part-1/other.pdf', 'application/pdf', 10);
`;

function user(uid: string, name: string): DataPrincipal {
  return { kind: 'user', uid, email: EMAIL(name), sessionId: SESSION };
}

let sql: SqliteD1;
let engine: DataEngine;
let r2: MemoryR2;
let env: DataPlaneEnv;

beforeEach(() => {
  sql = createSqliteDriver();
  sql.exec(FIXTURES);
  engine = createEngine({ driver: sql.driver });
  r2 = createMemoryR2();
  env = { ...opsEnv(), STORAGE_FILES: r2.binding, AUTH_JWT_SECRET: ['engine', 'test', 'value'].join('-') };
  r2.seed('rfq-files/RFQ-01122026-1/part-1/drawing.pdf', '%PDF-own', { contentType: 'application/pdf' });
  r2.seed(`rfq-files/${RFQ_OWN}/part-2/model.step`, 'ISO-10303-21;', { contentType: 'application/step' });
  r2.seed('rfq-files/RFQ-01122026-2/part-1/other.pdf', '%PDF-other', { contentType: 'application/pdf' });
  r2.seed('tenant-alpha/logo/a.png', 'png', { contentType: 'image/png' });
});

async function as(principal: DataPrincipal, method: string, path: string, body?: BodyInit, headers?: Record<string, string>): Promise<Response> {
  const auth = principal.kind === 'user' ? await engine.context(principal) : null;
  const request = new Request(`https://www.micronshub.eu/storage/v1/${path}`, { method, body, headers });
  return handleStorage(request, new URL(request.url).pathname.slice('/storage/v1/'.length), { env, principal, auth, engine });
}

describe('storage on the engine and the row policies', () => {
  it('a customer reads the files of its own RFQ and nothing of another customer, also through a borrowed path', async () => {
    const customer = user(U.customer, 'customer');
    expect((await as(customer, 'GET', 'object/rfq-files/RFQ-01122026-1/part-1/drawing.pdf')).status).toBe(200);
    expect((await as(customer, 'GET', `object/rfq-files/${RFQ_OWN}/part-2/model.step`)).status).toBe(200);
    const foreign = await as(customer, 'GET', 'object/rfq-files/RFQ-01122026-2/part-1/other.pdf');
    expect(foreign.status).toBe(400);
    expect(await foreign.json()).toEqual({ statusCode: '404', error: 'not_found', message: 'Object not found' });
    // The other customer reads its own file.
    expect((await as(user(U.other, 'other'), 'GET', 'object/rfq-files/RFQ-01122026-2/part-1/other.pdf')).status).toBe(200);
    expect((await as(user(U.other, 'other'), 'GET', 'object/rfq-files/RFQ-01122026-1/part-1/drawing.pdf')).status).toBe(400);
  });

  it('a partner reads the files of the parts of its orders only', async () => {
    const partner = user(U.partner, 'partner');
    expect((await as(partner, 'GET', 'object/rfq-files/RFQ-01122026-1/part-1/drawing.pdf')).status).toBe(200);
    expect((await as(partner, 'GET', 'object/rfq-files/RFQ-01122026-2/part-1/other.pdf')).status).toBe(400);
    // A file of the order that belongs to none of its parts.
    expect((await as(partner, 'GET', `object/rfq-files/${RFQ_OWN}/part-2/model.step`)).status).toBe(400);
  });

  it('staff read everything; the anonymous principal nothing', async () => {
    expect((await as(user(U.staff, 'staff'), 'GET', 'object/rfq-files/RFQ-01122026-2/part-1/other.pdf')).status).toBe(200);
    expect((await as({ kind: 'anon' }, 'GET', 'object/rfq-files/RFQ-01122026-1/part-1/drawing.pdf')).status).toBe(400);
  });

  it('a key under an RFQ number is downloadable and signable only while no other RFQ carries that number', async () => {
    const customer = user(U.customer, 'customer');
    const sign = () => as(customer, 'POST', 'object/sign/rfq-files/RFQ-01122026-1/part-1/drawing.pdf', JSON.stringify({ expiresIn: 60 }), { 'content-type': 'application/json' });
    expect((await as(customer, 'GET', 'object/rfq-files/RFQ-01122026-1/part-1/drawing.pdf')).status).toBe(200);
    // Staff give another customer's RFQ the same number.
    sql.exec(`UPDATE rfqs SET rfq_number = 'RFQ-01122026-1' WHERE id = '${RFQ_OTHER}'`);
    expect((await as(customer, 'GET', 'object/rfq-files/RFQ-01122026-1/part-1/drawing.pdf')).status).toBe(400);
    expect((await as(user(U.other, 'other'), 'GET', 'object/rfq-files/RFQ-01122026-1/part-1/drawing.pdf')).status).toBe(400);
    expect((await sign()).status).toBe(400);
    // A key under the RFQ's id stays readable.
    expect((await as(customer, 'GET', `object/rfq-files/${RFQ_OWN}/part-2/model.step`)).status).toBe(200);
    sql.exec(`UPDATE rfqs SET rfq_number = 'RFQ-01122026-2' WHERE id = '${RFQ_OTHER}'`);
    expect((await sign()).status).toBe(200);
  });

  it('a customer signs its own file and the signed URL works without auth', async () => {
    const r = await as(user(U.customer, 'customer'), 'POST', 'object/sign/rfq-files/RFQ-01122026-1/part-1/drawing.pdf', JSON.stringify({ expiresIn: 60 }), { 'content-type': 'application/json' });
    expect(r.status).toBe(200);
    const { signedURL } = (await r.json()) as { signedURL: string };
    const got = await as({ kind: 'anon' }, 'GET', signedURL.slice(1));
    expect(got.status).toBe(200);
    expect(await got.text()).toBe('%PDF-own');
  });

  it('tenant buckets come from the tenants table; the tenant admin uploads to its own tenant only', async () => {
    const list = (await (await as({ kind: 'anon' }, 'GET', 'bucket')).json()) as Array<{ id: string }>;
    const ids = list.map((b) => b.id);
    // The fixed rows first, then one row per tenant (the seed migration adds the default tenant too).
    expect(ids.slice(0, 4)).toEqual(['rfq-files', 'quote-files', 'documents', 'sitemaps']);
    expect(ids).toEqual(expect.arrayContaining(['tenant-alpha', 'tenant-beta']));
    expect(ids.slice(4).every((id) => id.startsWith('tenant-'))).toBe(true);
    expect((await as({ kind: 'anon' }, 'GET', 'object/public/tenant-alpha/logo/a.png')).status).toBe(200);
    const admin = user(U.tenantAdmin, 'tenant');
    const headers = { 'content-type': 'image/png', 'x-upsert': 'true' };
    expect((await as(admin, 'POST', 'object/tenant-alpha/logo/new.png', 'png', headers)).status).toBe(200);
    expect((await as(admin, 'POST', 'object/tenant-beta/logo/new.png', 'png', headers)).status).toBe(403);
    expect((await as(user(U.customer, 'customer'), 'POST', 'object/tenant-alpha/logo/x.png', 'png', headers)).status).toBe(403);
  });

  it('an inactive tenant bucket is absent for the anonymous principal and present for super_admin and its tenant admin', async () => {
    r2.seed('tenant-gamma/logo/g.png', 'png', { contentType: 'image/png' });
    const ids = async (p: DataPrincipal): Promise<string[]> => ((await (await as(p, 'GET', 'bucket')).json()) as Array<{ id: string }>).map((b) => b.id);
    const anonIds = await ids({ kind: 'anon' });
    expect(anonIds).toEqual(expect.arrayContaining(['tenant-alpha', 'tenant-beta']));
    expect(anonIds).not.toContain('tenant-gamma');
    expect(await ids(user(U.customer, 'customer'))).not.toContain('tenant-gamma');
    expect(await ids(user(U.staff, 'staff'))).not.toContain('tenant-gamma');
    expect(await ids(user(U.superAdmin, 'root'))).toEqual(expect.arrayContaining(['tenant-alpha', 'tenant-beta', 'tenant-gamma']));
    expect(await ids(user(U.tenantAdmin, 'tenant'))).toEqual(expect.arrayContaining(['tenant-alpha', 'tenant-gamma']));
    const pub = await as({ kind: 'anon' }, 'GET', 'object/public/tenant-gamma/logo/g.png');
    expect(pub.status).toBe(404);
    expect(await pub.json()).toEqual({ statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
    expect((await as({ kind: 'anon' }, 'GET', 'bucket/tenant-gamma')).status).toBe(404);
    const headers = { 'content-type': 'image/png', 'x-upsert': 'true' };
    expect((await as(user(U.tenantAdmin, 'tenant'), 'POST', 'object/tenant-gamma/logo/new.png', 'png', headers)).status).toBe(200);
    expect((await as(user(U.superAdmin, 'root'), 'POST', 'object/tenant-gamma/favicon/f.png', 'png', headers)).status).toBe(200);
    expect((await as(user(U.superAdmin, 'root'), 'GET', 'object/public/tenant-gamma/logo/g.png')).status).toBe(200);
  });
});
