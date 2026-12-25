// Auth context of a principal: roles, tenant roles, customer and partner ids (PHASE7_SPEC.md §4.5, F7-11).
//
// Rules the context enforces:
// - customer rows belong to an account by `user_id` only; an e-mail address never makes a customer row the caller's;
// - partner ids come from the partner rows whose e-mail equals the token e-mail (case-insensitive), and only for a
//   user who holds a partner role (assigned by staff);
// - staff = a staff role or the tenant role super_admin; admin = role admin or the tenant role super_admin.

import type { AuthContext, DataPrincipal, SqlDriver, SqlStatement, SqlValue } from '../types';

/** user_roles.role values that make a user staff. */
export const STAFF_ROLES: readonly string[] = Object.freeze(['admin', 'sales_rep', 'production_manager', 'accountant']);
/** user_roles.role values that make a user a partner. */
export const PARTNER_ROLES: readonly string[] = Object.freeze(['partner_seller', 'supplier']);
/** Tenant role (user_tenant_roles.role) of the platform super admin. */
export const SUPER_ADMIN_TENANT_ROLE = 'super_admin';
/** Tenant role (user_tenant_roles.role) of a tenant's administrator. */
export const TENANT_ADMIN_TENANT_ROLE = 'tenant_admin';

/** One batch of four SELECTs for a user; empty sets for anon; the service principal never needs one (no SQL). */
export async function buildAuthContext(driver: SqlDriver, p: DataPrincipal, now: string): Promise<AuthContext> {
  if (p.kind !== 'user') return emptyContext(p, now);
  const uid = p.uid.toLowerCase();
  const email = p.email === null || p.email === '' ? null : p.email;
  const [roleRows, tenantRows, customerRows, partnerRows] = await driver.batch(contextStatements(uid, email));

  const roles = uniqueTexts(roleRows.rows.map((row) => row.role));
  const tenantRoles = tenantRows.rows.map((row) => ({ tenantId: textOrNull(row.tenant_id), role: textOrNull(row.role) }));
  const superAdmin = tenantRoles.some((t) => t.role === SUPER_ADMIN_TENANT_ROLE);
  const staff = roles.some((r) => STAFF_ROLES.includes(r)) || superAdmin;
  const admin = roles.includes('admin') || roles.includes(SUPER_ADMIN_TENANT_ROLE) || superAdmin;
  const partner = roles.some((r) => PARTNER_ROLES.includes(r));

  return {
    principal: p,
    uid,
    email,
    roles,
    staff,
    admin,
    superAdmin,
    partner,
    customerIds: uniqueTexts(customerRows.rows.map((row) => row.id)),
    partnerIds: partner ? uniqueTexts(partnerRows.rows.map((row) => row.id)) : [],
    tenantIds: uniqueTexts(tenantRoles.map((t) => t.tenantId)),
    tenantAdminIds: uniqueTexts(tenantRoles.filter((t) => t.role === TENANT_ADMIN_TENANT_ROLE).map((t) => t.tenantId)),
    now,
  };
}

/** The four SELECTs of a user's context, in batch order: roles, tenant roles, own customer rows, partner rows. */
export function contextStatements(uid: string, email: string | null): SqlStatement[] {
  const partnerParams: SqlValue[] = [email, email, uid];
  return [
    { sql: 'SELECT role FROM user_roles WHERE user_id = ? ORDER BY role', params: [uid] },
    { sql: 'SELECT tenant_id, role FROM user_tenant_roles WHERE user_id = ? ORDER BY created_at, id', params: [uid] },
    { sql: 'SELECT id FROM customers WHERE user_id = ? ORDER BY created_at, id', params: [uid] },
    {
      sql:
        "SELECT id FROM production_partners WHERE status = 'partner' AND ? IS NOT NULL AND lower(email) = lower(?) AND EXISTS " +
        "(SELECT 1 FROM user_roles WHERE user_id = ? AND role IN ('partner_seller', 'supplier')) ORDER BY created_at, id",
      params: partnerParams,
    },
  ];
}

/** The context of a principal that needs no lookup: anon (empty sets) and service. */
export function emptyContext(p: DataPrincipal, now: string): AuthContext {
  return {
    principal: p,
    uid: p.kind === 'user' ? p.uid.toLowerCase() : null,
    email: p.kind === 'user' ? p.email : null,
    roles: [],
    staff: false,
    admin: false,
    superAdmin: false,
    partner: false,
    customerIds: [],
    partnerIds: [],
    tenantIds: [],
    tenantAdminIds: [],
    now,
  };
}

function textOrNull(v: SqlValue | undefined): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

function uniqueTexts(values: ReadonlyArray<SqlValue | undefined>): string[] {
  const out: string[] = [];
  for (const v of values) {
    const t = textOrNull(v);
    if (t !== null && !out.includes(t)) out.push(t);
  }
  return out;
}
