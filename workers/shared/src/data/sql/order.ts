// ORDER BY with the Postgres NULLS defaults and COLLATE NOCASE (PHASE7_SPEC.md §4.4.4, F7-10).
//
// ASC → NULLS LAST, DESC → NULLS FIRST unless the term says otherwise, emitted as `(c IS NULL) <dir>, c <dir>`.
// Text sorts case-insensitively first, then by the binary order (an approximation of en_US collation); an enum
// sorts by the order of its labels, as Postgres does.

import type { OrderTerm } from '../types';
import { columnRef, requireColumn, tableMeta } from './build-read';
import type { BuildContext } from './build-read';
import { sqlString } from './json-expr';

/** `ORDER BY` terms (without the keyword) for `terms` over the row alias, or '' when there are none. */
export function orderSql(bc: BuildContext, table: string, terms: readonly OrderTerm[], alias: string): string {
  const meta = tableMeta(bc.schema, table);
  const parts: string[] = [];
  for (const term of terms) {
    const col = requireColumn(meta, term.column);
    const ref = columnRef(bc, table, col, alias);
    const dir = term.desc ? 'DESC' : 'ASC';
    const nullsFirst = term.nulls === null ? term.desc : term.nulls === 'first';
    parts.push(`(${ref} IS NULL) ${nullsFirst ? 'DESC' : 'ASC'}`);
    if (col.kind === 'enum' && col.enumValues && col.enumValues.length > 0) {
      const whens = col.enumValues.map((v, i) => `WHEN ${sqlString(v)} THEN ${i}`).join(' ');
      parts.push(`CASE ${ref} ${whens} END ${dir}`);
    } else if (col.kind === 'text') {
      parts.push(`${ref} COLLATE NOCASE ${dir}`, `${ref} ${dir}`);
    } else {
      parts.push(`${ref} ${dir}`);
    }
  }
  return parts.join(', ');
}
