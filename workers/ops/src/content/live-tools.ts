// The public calculators that answer 200, for the sitemap and the page checks (roadmap WP 7.6): the same rule as the
// site (workers/site/src/tools.ts, middleware/tools/slugs.ts effectiveLive): flag site.calculators on, the tool named
// in value.live, and for a cost estimate at least one usable active row of public_estimate_rules (rates.ts). Whatever cannot be
// read counts as not live.

import { DRAWING_CHECK_FLAG } from '../../../../middleware/drawing-check/slugs';
import { RATE_COLUMNS, rateOfRow } from '../../../../middleware/tools/rates';
import { effectiveLive, NEEDS_RATES, isToolId, TOOLS_FLAG, type ToolId } from '../../../../middleware/tools/slugs';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { LivePage } from './sitemap-xml';

/** The calculators, then the free drawing check (roadmap WP 10.1), which has a flag of its own. */
export async function liveTools(env: OpsEnv, db: Db): Promise<LivePage[]> {
  const check: LivePage[] = (await readFlag(env, DRAWING_CHECK_FLAG)).enabled ? ['drawing-check'] : [];
  return [...(await liveCalculators(env, db)), ...check];
}

async function liveCalculators(env: OpsEnv, db: Db): Promise<ToolId[]> {
  const flag = await readFlag(env, TOOLS_FLAG);
  if (!flag.enabled) return [];
  const wanted = Array.isArray(flag.value.live) ? flag.value.live.filter(isToolId) : [];
  const withRates = new Set<ToolId>();
  for (const id of wanted.filter((x) => NEEDS_RATES.has(x))) {
    try {
      const rows = await db.select('public_estimate_rules', { columns: RATE_COLUMNS, filters: [['tool', 'eq', id], ['unit', 'eq', 'm2'], ['is_active', 'is', true]], limit: 200 });
      if (rows.some((r) => rateOfRow(r) !== null)) withRates.add(id);
    } catch {
      // not live in this run
    }
  }
  return effectiveLive(wanted, (id) => withRates.has(id));
}
