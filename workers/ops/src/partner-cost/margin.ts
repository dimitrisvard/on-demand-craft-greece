// The two pricing_rules rows that turn a partner's cost into a price (roadmap WP 4.2), read and saved by an ADMIN through
// POST /api/agent/partner-cost: margin_on_partner_cost (percent of the price) and min_order_value (EUR per quote).
//
// Rules
//   - No value is proposed: without a row there is no margin and no minimum.
//   - A row is never changed in place, because quotes name the rule they were priced with. A new value is a new row with
//     the next version (the calculator takes the highest); after it the old row is switched off. Between the two writes
//     the new one already counts.
//   - The form knows the row for every material and quantity that is valid today. Other active rows of the two keys, for one
//     material or quantity or with other dates, are counted and left alone.
//   - Two people saving at the same moment: the second one gets 'stale' (unique index on the version).
//   - Nothing here logs a value.

import { MARGIN_RULE, type MarginRules, type MarginRulesState } from '../../../shared/src/business/partner-cost';
import { DbError } from '../db/postgrest';
import type { Ports } from '../ports/index';
import { activeRules, isoDay, numberOf, ruleProblem, ruleValue } from '../pricing/rules';
import type { PricingRuleRow } from '../pricing/types';

const MINIMUM_RULE = 'min_order_value';
type Key = typeof MARGIN_RULE | typeof MINIMUM_RULE;

const isEmpty = (match: PricingRuleRow['material_match']): boolean => !match || Object.keys(match).length === 0;

async function readRows(ports: Ports, tenantId: string, key: Key): Promise<PricingRuleRow[]> {
  return ports.db.select<PricingRuleRow & Record<string, unknown>>('pricing_rules', {
    filters: [['tenant_id', 'eq', tenantId], ['rule_key', 'eq', key]],
    order: [{ column: 'version', ascending: false }],
  });
}

/** The rows the form stands for, newest first: global, for everything, valid today. */
function general(rows: readonly PricingRuleRow[], at: Date): PricingRuleRow[] {
  return activeRules(rows, at).filter((r) => r.process === 'global' && isEmpty(r.material_match) && numberOf(r.qty_min) === null && numberOf(r.qty_max) === null);
}

function shown(rows: readonly PricingRuleRow[], at: Date): number | null {
  const rule = general(rows, at).find((r) => ruleProblem(r) === null);
  if (!rule) return null;
  const value = ruleValue(rule);
  return rule.rule_key === MARGIN_RULE ? Number((value * 100).toFixed(4)) : value;
}

export async function loadMargin(ports: Ports, tenantId: string): Promise<MarginRulesState> {
  const at = ports.clock.now();
  const [margin, minimum] = await Promise.all([readRows(ports, tenantId, MARGIN_RULE), readRows(ports, tenantId, MINIMUM_RULE)]);
  const special = [margin, minimum].reduce((n, rows) => n + rows.filter((r) => r.is_active !== false).length - general(rows, at).length, 0);
  return { v: 1, ok: true, margin_percent: shown(margin, at), min_order_value: shown(minimum, at), currency: 'EUR', special_rules: special };
}

async function saveRule(ports: Ports, tenantId: string, uid: string | null, key: Key, value: number | null): Promise<void> {
  const at = ports.clock.now();
  const rows = await readRows(ports, tenantId, key);
  const old = general(rows, at);
  if (value === shown(rows, at) && old.length <= 1 && (value !== null || old.length === 0)) return;
  if (value !== null) {
    await ports.db.insert('pricing_rules', {
      tenant_id: tenantId,
      process: 'global',
      rule_key: key,
      value,
      unit: key === MARGIN_RULE ? 'pct' : 'EUR',
      currency: 'EUR',
      version: Math.max(0, ...rows.map((r) => numberOf(r.version) ?? 1)) + 1,
      valid_from: isoDay(at),
      updated_by: uid,
    });
  }
  if (old.length > 0) await ports.db.update('pricing_rules', { is_active: false, updated_by: uid }, { filters: [['id', 'in', old.map((r) => r.id)]] });
}

/** Saves both values; 'stale' when somebody else saved at the same moment. The minimum goes first, so that the margin
 *  never prices a quote without the minimum it was entered with. */
export async function saveMargin(ports: Ports, tenantId: string, uid: string | null, rules: MarginRules): Promise<MarginRulesState | 'stale'> {
  try {
    await saveRule(ports, tenantId, uid, MINIMUM_RULE, rules.min_order_value);
    await saveRule(ports, tenantId, uid, MARGIN_RULE, rules.margin_percent);
  } catch (error) {
    if (error instanceof DbError && error.code === '23505') return 'stale';
    throw error;
  }
  return loadMargin(ports, tenantId);
}
