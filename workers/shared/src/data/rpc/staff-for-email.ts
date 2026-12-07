// agent_staff_for_email (PHASE7_SPEC.md §4.7.2; agent layer, service only): the account id and its staff roles
// (user_roles only; tenant roles are not consulted) for a case-insensitive e-mail match; no row without a staff role.

import type { RpcSpec } from './registry';
import { runOne, textArg } from './util';

const STAFF_ROLES = ['admin', 'sales_rep', 'production_manager', 'accountant'];

export const agentStaffForEmail: RpcSpec = {
  name: 'agent_staff_for_email',
  args: { p_email: { kind: 'text', required: true } },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const email = textArg(args.p_email);
    if (email === null) return [];
    const r = await runOne(rc.driver, {
      sql: 'SELECT u."id" AS "user_id", ur."role" AS "role" FROM "auth_users" u JOIN "user_roles" ur ON ur."user_id" = u."id" '
        + `WHERE lower(u."email") = lower(?) AND ur."role" IN (${STAFF_ROLES.map(() => '?').join(', ')}) ORDER BY u."id", ur."role"`,
      params: [email, ...STAFF_ROLES],
    });
    const out: Array<{ user_id: unknown; roles: string[] }> = [];
    for (const row of r.rows) {
      const last = out[out.length - 1];
      if (last && last.user_id === row.user_id) last.roles.push(String(row.role));
      else out.push({ user_id: row.user_id, roles: [String(row.role)] });
    }
    return out;
  },
};
