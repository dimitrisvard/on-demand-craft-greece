// Embedded resources as correlated subqueries (PHASE7_SPEC.md §4.4.2, §4.6.4).
//
// The relation is resolved by table name: many-to-one when the parent holds exactly one FK to the target (→ object
// or null), one-to-many when the target holds exactly one FK to the parent (→ array, [] when none, in the target's
// rowid order); no candidate → 400 PGRST200; more than one → 300 PGRST201. The embedded rows are filtered by the
// target's SELECT rule for the same principal, so a to-one target the principal may not see is null.

import { pgError } from '../errors';
import type { ForeignKeyMeta, SchemaMeta, SelectItem } from '../types';
import { andAll, nextAlias, policy, policyTerm, requireBrowser, rowJson } from './build-read';
import type { BuildContext } from './build-read';
import { cat, quoteIdent } from './json-expr';
import type { Frag } from './json-expr';

export interface Relation {
  kind: 'to_one' | 'to_many';
  target: string;
  fk: ForeignKeyMeta;
}

/** Resolves `relation` from `parent`; throws PGRST200 (none) or PGRST201 (ambiguous). */
export function resolveRelation(schema: SchemaMeta, parent: string, relation: string): Relation {
  const notFound = () =>
    pgError(400, 'PGRST200', `Could not find a relationship between '${parent}' and '${relation}' in the schema cache`, `Searched for a foreign key relationship between '${parent}' and '${relation}' in the schema 'public', but no matches were found.`);
  const target = Object.prototype.hasOwnProperty.call(schema.tables, relation) ? schema.tables[relation] : undefined;
  const parentMeta = schema.tables[parent];
  if (!target || !parentMeta) throw notFound();
  const candidates: Relation[] = [];
  for (const fk of parentMeta.foreignKeys) {
    if (fk.refTable === relation) candidates.push({ kind: 'to_one', target: relation, fk });
  }
  for (const fk of target.foreignKeys) {
    // A self-reference is already listed as to-one above.
    if (fk.refTable === parent && relation !== parent) candidates.push({ kind: 'to_many', target: relation, fk });
  }
  if (candidates.length === 0) throw notFound();
  if (candidates.length > 1) {
    throw pgError(
      300,
      'PGRST201',
      `Could not embed because more than one relationship was found for '${parent}' and '${relation}'`,
      candidates.map((c) => c.fk.name).join(', '),
      `Try changing '${relation}' to one of the following: ${candidates.map((c) => `'${relation}!${c.fk.name}'`).join(', ')}. Find the desired relationship in the 'details' key.`,
    );
  }
  return candidates[0];
}

/** `json((SELECT …))` of one embedded resource over the parent row alias. */
export function embedFrag(bc: BuildContext, parent: string, parentAlias: string, item: Extract<SelectItem, { kind: 'embed' }>, depth: number): Frag {
  const rel = resolveRelation(bc.schema, parent, item.relation);
  requireBrowser(bc, rel.target);
  const alias = nextAlias(bc);
  const targetMeta = bc.schema.tables[rel.target];
  const join =
    rel.kind === 'to_one'
      ? rel.fk.columns.map((c, i) => `${alias}.${quoteIdent(rel.fk.refColumns[i])} = ${parentAlias}.${quoteIdent(c)}`).join(' AND ')
      : rel.fk.columns.map((c, i) => `${alias}.${quoteIdent(c)} = ${parentAlias}.${quoteIdent(rel.fk.refColumns[i])}`).join(' AND ');
  const where = andAll([cat(join), policyTerm(policy(bc, rel.target, 'select', alias))]);
  const row = rowJson(bc, rel.target, item.items, alias, depth);
  const from = `FROM ${quoteIdent(rel.target)} AS ${alias}`;
  if (rel.kind === 'to_one') {
    return cat('json((SELECT ', row, ` ${from} WHERE `, where ?? cat('1'), ' LIMIT 1))');
  }
  const order = targetMeta.kind === 'table' ? ` ORDER BY ${alias}.rowid` : '';
  return cat('json((SELECT json_group_array(json(x)) FROM (SELECT ', row, ` AS x ${from} WHERE `, where ?? cat('1'), `${order})))`);
}
