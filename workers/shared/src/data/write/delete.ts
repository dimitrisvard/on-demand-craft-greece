// Delete path (PHASE7_SPEC.md §4.4.6, §4.6.4, §4.8 deny rules).
//
// `DELETE FROM <t> AS r WHERE <filters> AND <delete rule> RETURNING …`; without a filter → 400 21000. A table whose
// hooks refuse deletes (deny) answers 403 42501 for every principal, the service principal included. The
// table's afterDelete hook statements follow in the same batch.

import { pgError } from '../errors';
import { hookDenial } from '../hooks';
import type { Condition, Logic, WriteOptions, WriteResult } from '../types';
import { andAll, policy, policyTerm, whereFrag } from '../sql/build-read';
import type { BuildContext } from '../sql/build-read';
import { ROW_ALIAS, deleteStatement, returningFrag } from '../sql/build-write';
import { hooksOf, representation, writableTable, writtenRows } from './defaults';
import type { WriteCore } from './defaults';
import { missingWhere } from './update';

/** The answer to a command a table's hooks refuse: the hook gives a SQLSTATE code or a message (code 42501). */
export function deniedByHook(rule: string, table: string, command: string) {
  if (/^[0-9A-Z]{5}$/.test(rule)) return pgError(403, rule, `${command} on table "${table}" is not allowed`);
  return pgError(403, '42501', rule);
}

export async function runDelete(core: WriteCore, bc: BuildContext, table: string, where: ReadonlyArray<Condition | Logic>, o: WriteOptions): Promise<WriteResult> {
  const meta = writableTable(bc, table, 'delete from');
  const deny = hooksOf(table)?.deny?.delete;
  if (deny) throw hookDenial(table, 'delete') ?? deniedByHook(deny, table, 'DELETE');
  if (where.length === 0) throw missingWhere('DELETE');
  const rule = policy(bc, table, 'delete', ROW_ALIAS);
  const stmt = deleteStatement(meta, andAll([whereFrag(bc, table, where, ROW_ALIAS), policyTerm(rule)]), returningFrag(bc, meta, o.returning));
  const results = await core.batch([stmt, ...(hooksOf(table)?.afterDelete?.() ?? [])], { table, command: 'delete' }, bc);
  const written = writtenRows(results);
  return { rows: await representation(core, bc, meta, o.returning, written, o.single), changes: written.length };
}
