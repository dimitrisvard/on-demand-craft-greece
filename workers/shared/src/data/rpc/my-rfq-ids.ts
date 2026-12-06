// my_rfq_ids (PHASE7_SPEC.md §4.7.1): ids of the RFQs of the caller's customers rows (customers.user_id = the caller,
// F7-11). The site upload gate calls it with the user's token (workers/site/src/auth/db.ts:86).

import type { RpcSpec } from './registry';
import { runOne } from './util';

export const myRfqIds: RpcSpec = {
  name: 'my_rfq_ids',
  args: {},
  result: 'scalars',
  callers: ['signed_in'],
  async run(_args, rc) {
    const customers = rc.ctx.customerIds;
    if (customers.length === 0) return [];
    const r = await runOne(rc.driver, {
      sql: 'SELECT "id" FROM "rfqs" WHERE "customer_id" IN (SELECT "value" FROM json_each(?)) ORDER BY "id"',
      params: [JSON.stringify(customers)],
    });
    return r.rows.map((row) => row.id);
  },
};
