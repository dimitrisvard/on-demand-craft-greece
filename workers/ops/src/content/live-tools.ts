// The public calculators that answer 200, for the sitemap and the page checks (roadmap WP 7.6): the same rule as the
// site (workers/site/src/tools.ts, middleware/tools/slugs.ts effectiveLive): flag site.calculators on, the tool named
// in value.live, and for a cost estimate at least one usable active row of public_estimate_rules. Whatever cannot be
// read counts as not live.

import { effectiveLive, NEEDS_RATES, isToolId, TOOLS_FLAG, type ToolId } from '../../../../middleware/tools/slugs';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import type { OpsEnv } from '../env';

type RateRow = { low_eur_per_unit: number | null; high_eur_per_unit: number | null };

export async function liveTools(env: OpsEnv, db: Db): Promise<ToolId[]> {
  const flag = await readFlag(env, TOOLS_FLAG);
  if (!flag.enabled) return [];
  const wanted = Array.isArray(flag.value.live) ? flag.value.live.filter(isToolId) : [];
  const withRates = new Set<ToolId>();
  for (const id of wanted.filter((x) => NEEDS_RATES.has(x))) {
    try {
      const rows = await db.select<RateRow>('public_estimate_rules', { columns: 'low_eur_per_unit,high_eur_per_unit', filters: [['tool', 'eq', id], ['unit', 'eq', 'm2'], ['is_active', 'is', true]], limit: 1 });
      if (rows.some((r) => Number(r.low_eur_per_unit) > 0)) withRates.add(id);
    } catch {
      // not live in this run
    }
  }
  return effectiveLive(wanted, (id) => withRates.has(id));
}
