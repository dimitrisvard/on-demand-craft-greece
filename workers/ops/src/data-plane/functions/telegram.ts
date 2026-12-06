// Telegram bot webhook for lead and tender commands (PHASE7_SPEC.md §4.11 rows 29, 30, F7-25).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-8b implements the bodies.
// The handler names are frozen as well: the WP7-8a registry (registry.ts) imports them.

import type { FnContext } from './registry';

/** /functions/v1/telegram-leads-bot and /functions/v1/telegram-tenders-bot (one handler). */
export async function telegramBot(request: Request, rest: string, fc: FnContext): Promise<Response> {
  throw new Error('not implemented: WP7-8b');
}
