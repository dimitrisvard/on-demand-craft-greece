// The public calculators that answer 200, for the sitemap and the page checks (roadmap WP 7.6 and 10.4): the same rule as
// the site (workers/site/src/tools.ts, middleware/tools/slugs.ts wantedTools and effectiveLive): site.calculators on and
// the tool named in value.live, or its own switch on; and for a price at least one usable active row of
// public_estimate_rules (rates.ts). Whatever cannot be read counts as not live.

import { BEND_DATA_FLAG } from '../../../../middleware/bend-data/slugs';
import { bendData } from '../../../../middleware/bend-data/source';
import { DRAWING_CHECK_FLAG } from '../../../../middleware/drawing-check/slugs';
import { DESIGN_OFFICE_FLAG } from '../../../shared/src/business/design-office';
import { REPLACEMENT_FLAG } from '../../../shared/src/business/replacement-part';
import { hasRatesFor, toolRateOfRow, type ToolRate } from '../../../../middleware/tools/rates';
import { effectiveLive, NEEDS_RATES, TOOL_FLAGS, wantedTools, type ToolId } from '../../../../middleware/tools/slugs';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { LivePage } from './sitemap-xml';

/** The calculators, then the free drawing check (roadmap WP 10.1), the bend data (WP 10.5), "Part no longer available?" (WP 10.7) and the page for design offices (WP 10.8), each
 *  with a flag of its own; the bend data also need the workshop's own values in their source file. */
export async function liveTools(env: OpsEnv, db: Db): Promise<LivePage[]> {
  const check: LivePage[] = (await readFlag(env, DRAWING_CHECK_FLAG)).enabled ? ['drawing-check'] : [];
  const bend: LivePage[] = bendData() && (await readFlag(env, BEND_DATA_FLAG)).enabled ? ['bend-data'] : [];
  const parts: LivePage[] = (await readFlag(env, REPLACEMENT_FLAG)).enabled ? ['replacement-parts'] : [];
  const offices: LivePage[] = (await readFlag(env, DESIGN_OFFICE_FLAG)).enabled ? ['design-offices'] : [];
  return [...(await liveCalculators(env, db)), ...check, ...bend, ...parts, ...offices];
}

async function liveCalculators(env: OpsEnv, db: Db): Promise<ToolId[]> {
  const flags = new Map(await Promise.all(TOOL_FLAGS.map(async (key) => [key, await readFlag(env, key)] as const)));
  const wanted = wantedTools({ on: (key) => flags.get(key)!.enabled, value: (key) => flags.get(key)!.value });
  let rates: ToolRate[] = [];
  if (wanted.some((id) => NEEDS_RATES.has(id))) {
    try {
      const rows = await db.select('public_estimate_rules', { columns: '*', filters: [['is_active', 'is', true]], limit: 1000 });
      rates = rows.map(toolRateOfRow).filter((r): r is ToolRate => r !== null);
    } catch {
      // no price is live in this run
    }
  }
  return effectiveLive(wanted, (id) => hasRatesFor(id, rates));
}
