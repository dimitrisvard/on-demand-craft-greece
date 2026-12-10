// next_po_number (PHASE7_SPEC.md §4.7.1): `PO-<DDMMYYYY UTC>-<1 + the largest n of today>`. Nothing is reserved (as
// live): create_order_from_quote computes its own number inside its INSERT, so D1's single writer serialises it.

import type { RpcSpec } from './registry';
import { bindPrefix, dailyNumberSql } from './public-rfq';
import { ddmmyyyy, runOne } from './util';
import type { SqlStatement } from '../types';

/** The `PO-<DDMMYYYY>-` prefix of a day (UTC). */
export function poPrefix(now: Date): string {
  return `PO-${ddmmyyyy(now)}-`;
}

/** SQL scalar (with its parameters) of the next PO number of the day, read from the orders present. */
export function poNumberSql(now: Date): SqlStatement {
  return bindPrefix(dailyNumberSql('orders', 'po_number'), poPrefix(now));
}

export const nextPoNumber: RpcSpec = {
  name: 'next_po_number',
  args: {},
  result: 'scalar',
  callers: ['signed_in'],
  async run(_args, rc) {
    const n = poNumberSql(rc.now);
    const r = await runOne(rc.driver, { sql: `SELECT ${n.sql} AS "po"`, params: n.params });
    return r.rows[0]?.po ?? null;
  },
};
