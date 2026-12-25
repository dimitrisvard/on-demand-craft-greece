// The switch agent.lead_radar (roadmap WP 10.2). Countries and sizes are those of agent.outreach: one list for all sources.

import { isRadarSource, type RadarSourceKey } from '../../../shared/src/business/radar';
import type { AgentFlag } from '../agents/flags';

export const RADAR_FLAG = 'agent.lead_radar' as const;

/** The sources that are on: value.sources is a list of keys. */
export function radarSources(flag: Pick<AgentFlag, 'enabled' | 'mode' | 'value'>): RadarSourceKey[] {
  if (!flag.enabled) return [];
  const v = flag.value.sources;
  return Array.isArray(v) ? [...new Set(v.filter(isRadarSource))] : [];
}
