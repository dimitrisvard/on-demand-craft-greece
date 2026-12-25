// What an inline job of the schedule returns when 'succeeded' with plain counts is not enough: its own final status and
// what its model calls cost (src/cron/run-schedule.ts closes the run with both). Such a job catches its own errors after
// the first model call, because a thrown error closes the run without the cost.

import type { closeRun, UsageAcc } from '../agents/runs';

export class InlineResult {
  constructor(readonly outcome: Parameters<typeof closeRun>[2], readonly usage: UsageAcc) {}
}
