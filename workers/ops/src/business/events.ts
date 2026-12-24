// emitEvent(): the one way to record a business event (table business_events, roadmap WP 1.1). Types and payload rules
// are in workers/shared/src/business/events.ts.
//
//   emitEvent(env, db, event)      1. the row (event.key: a repeated report writes nothing and stops here)
//                                  2. one Analytics Engine point (event 'business', step = type, index = subject id)
//                                  3. the message 'business-event' on the queue agent-events, for the consumers
//   quoteWon(env, db, event)       emitEvent, after making sure the request has an attribution row
//   storeEffects(env, db, effects) what an RPC reported (engine option onEffects)
//
// Rules
//   - Nothing here throws, and nothing takes longer than EMIT_TIMEOUT_MS: a request, a quote send or an order never
//     fails or waits because of its event. Inside a request, call it through ctx.waitUntil; inside a Workflow step,
//     await it after the step's own work.
//   - The row is the record; the message is only the signal. No row, no message. A consumer that must not miss an
//     event reads the table.
//   - A new consumer hooks into businessEvent() of src/queues/agent-events.ts.

import type { RpcEffect } from '../../../shared/src/business/events';
import { cleanPayload, isBusinessEvent, type BusinessEvent } from '../../../shared/src/business/events';
import { formatLogLine } from '../../../shared/src/http/log';
import { writeEvent } from '../agents/events';
import type { Db } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { BusinessEventMessageV1 } from '../queues/messages';
import { ensureRfqAttribution, logWriteFailure, recordAttribution } from './records';

export const EMIT_TIMEOUT_MS = 3_000;

export type EmitEnv = Partial<Pick<OpsEnv, 'EVENTS' | 'AGENT_EVENTS'>>;
/** 'late' = not finished within the limit (it may still be written). */
export type EmitResult = 'recorded' | 'duplicate' | 'failed' | 'late';

export async function bounded<T>(work: Promise<T>, late: T, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((resolve) => { timer = setTimeout(() => resolve(late), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

async function emit(env: EmitEnv, db: Db, event: BusinessEvent): Promise<EmitResult> {
  try {
    if (!isBusinessEvent(event)) {
      logWriteFailure('event', 'invalid', null);
      return 'failed';
    }
    const id = crypto.randomUUID();
    const payload = cleanPayload(event.payload);
    const written = await db.insert(
      'business_events',
      { id, type: event.type, subject_type: event.subject_type, subject_id: event.subject_id, event_key: event.key ?? id, payload },
      { onConflict: ['event_key'], ignoreDuplicates: true, returning: 'id' },
    );
    if (written.length === 0) return 'duplicate';
    writeEvent(env.EVENTS, { event: 'business', run_id: event.subject_id, agent: 'business', step: event.type, outcome: 'recorded' });
    const message: BusinessEventMessageV1 = { v: 1, type: 'business-event', event_id: id, event: event.type, subject_type: event.subject_type, subject_id: event.subject_id, payload };
    try {
      await env.AGENT_EVENTS?.send(message, { contentType: 'json' });
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'business event not queued', { event: event.type, id }));
    }
    return 'recorded';
  } catch (error) {
    logWriteFailure('event', event?.type ?? 'unknown', error);
    return 'failed';
  }
}

export function emitEvent(env: EmitEnv, db: Db, event: BusinessEvent, timeoutMs = EMIT_TIMEOUT_MS): Promise<EmitResult> {
  return bounded(emit(env, db, event), 'late', timeoutMs);
}

export async function quoteWon(env: EmitEnv, db: Db, event: BusinessEvent, timeoutMs = EMIT_TIMEOUT_MS): Promise<EmitResult> {
  return bounded(
    (async () => {
      await ensureRfqAttribution(db, event.subject_id);
      return emit(env, db, event);
    })(),
    'late',
    timeoutMs,
  );
}

/** Attribution first, so a consumer of the event finds it. */
export async function storeEffects(env: EmitEnv, db: Db, effects: readonly RpcEffect[], timeoutMs = EMIT_TIMEOUT_MS): Promise<void> {
  const all = async (): Promise<void> => {
    for (const e of effects) if (e.kind === 'attribution') await recordAttribution(db, e.attribution);
    for (const e of effects) {
      if (e.kind !== 'event') continue;
      if (e.event.type === 'quote_won') await ensureRfqAttribution(db, e.event.subject_id);
      await emit(env, db, e.event);
    }
  };
  await bounded(all(), undefined, timeoutMs);
}
