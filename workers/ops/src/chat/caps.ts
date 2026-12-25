// The notice about a reached AI cost cap of an assistant (roadmap WP 3.2, 5.1): once per flag and month, or once per
// flag and day (UTC). The caps themselves are checked by rpc chat_turn_begin.

import type { ChatRefusal } from '../../../shared/src/data/rpc/chat';
import { FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { monthKey, sendCapNotice, sendMonthlyCapNotice, usd } from '../agents/monthly-cap';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';

export type AssistantFlag = 'agent.chat' | 'agent.voice';

/** What people hear while the day's cap is reached. */
const MEANWHILE: Readonly<Record<AssistantFlag, string>> = {
  'agent.chat': 'It tells visitors that it is not available until midnight UTC. Unusually many questions can also mean misuse.',
  'agent.voice': 'Until midnight UTC it answers no questions; it still takes quote requests. Unusually many calls can also mean misuse.',
};

export const isCapRefusal = (r: ChatRefusal): r is 'day_cap' | 'month_cap' => r === 'day_cap' || r === 'month_cap';

export async function capNotice(env: OpsEnv, ports: Pick<Ports, 'db' | 'clock' | 'telegram'>, flag: AssistantFlag, reason: 'day_cap' | 'month_cap', s: { day_cents: number; month_cents: number }): Promise<void> {
  const now = ports.clock.now();
  if (reason === 'month_cap') return sendMonthlyCapNotice(env, ports, flag, s.month_cents, monthKey(now));
  const day = now.toISOString().slice(0, 10);
  return sendCapNotice(env, ports, {
    flag,
    runKey: `day-cap:${flag}:${day}`,
    text: `AI cost cap reached: "${FLAG_REGISTRY[flag].label}" may spend ${usd(s.day_cents)} a day and has used it for ${day}. ${MEANWHILE[flag]} You can change the cap in the dashboard: Approvals, Agent switches.`,
    output: { flag, day, cap_cents: s.day_cents },
  });
}
