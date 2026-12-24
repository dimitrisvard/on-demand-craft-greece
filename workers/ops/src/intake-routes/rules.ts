// Table intake_routes: the sender rules of the mail routing (matching: shared/src/business/intake-routes.ts).

import { isIntakeRoute, matchIntakeRoute, type IntakeRoute, type IntakeRouteRule } from '../../../shared/src/business/intake-routes';
import type { Db } from '../db/postgrest';

export const INTAKE_ROUTES_TABLE = 'intake_routes';
const RULES_MAX = 1000;

/** The route the enabled rules give a mail, or null. */
export async function routeOfMail(db: Db, from: string | null, subject: string | null): Promise<IntakeRoute | null> {
  const rules = await db.select<IntakeRouteRule & Record<string, unknown>>(INTAKE_ROUTES_TABLE, {
    columns: 'sender_pattern,subject_pattern,route',
    filters: [['enabled', 'eq', true]],
    limit: RULES_MAX,
  });
  return matchIntakeRoute(rules, from, subject);
}

/** From now on every mail of this address takes the route (one rule per address; a later choice replaces it). */
export async function rememberSender(db: Db, from: string, route: IntakeRoute, now: Date): Promise<void> {
  await db.insert(
    INTAKE_ROUTES_TABLE,
    { sender_pattern: from.trim().toLowerCase(), subject_pattern: '', route, enabled: true, note: 'Set in the RFQ inbox', updated_at: now.toISOString() },
    { onConflict: ['sender_pattern', 'subject_pattern'], ignoreDuplicates: false },
  );
}

/** What inbound_emails.classification says about the route. by 'staff' is a person's choice and outlives a rerun. */
export interface RouteTag {
  route: IntakeRoute;
  route_by: 'rule' | 'staff';
}

export function staffRoute(classification: Record<string, unknown> | null | undefined): IntakeRoute | null {
  return classification?.route_by === 'staff' && isIntakeRoute(classification.route) ? classification.route : null;
}
