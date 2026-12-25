// Rows of the table techpilot_rfqs: one per marketplace and request number (roadmap WP 6.1), and the route handler that
// fills it.
//
// Rules
//   - Rows are written only after a person confirmed the mail, or in mode 'auto' for an authenticated sender (the intake
//     Workflow decides). The number is the key, so a repeated mail makes no second row.
//   - A later mail about a known request adds what was missing and may only move the deadline back in time: the later
//     day counts. So the result does not depend on the order in which mails are handled, or handled again.
//   - The reader has no field for a contact person and takes addresses and links out of every value. A title or another
//     free text is stored as the mail words it.

import { platformReading, TECHPILOT_FLAG, type MarketplaceKey, type PlatformFacts, type PlatformRequest } from '../../../shared/src/business/marketplaces';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import type { RouteHandler } from '../intake-routes/handlers';
import { readMarketplaceMail } from './parse';

export interface PlatformRow {
  id: string;
  tenant_id: string;
  marketplace: string;
  request_number: string;
  title: string;
  facts: PlatformFacts;
  /** YYYY-MM-DD */
  deadline: string | null;
  url: string | null;
  inbound_email_id: string | null;
  /** The request staff made of it, to ask partners for cost. */
  rfq_id: string | null;
  /** When its card was made; null = not suggested yet. */
  shown_at: string | null;
  created_at: string;
  updated_at: string;
}

export const TABLE = 'techpilot_rfqs';
/** A technical limit, not a promise of the marketplace: how long a request without a readable deadline is kept open. */
export const OPEN_DAYS = 30;
const DAY_MS = 86_400_000;

export function isOpen(row: Pick<PlatformRow, 'deadline' | 'created_at'>, now: Date): boolean {
  return row.deadline === null ? now.getTime() - Date.parse(row.created_at) <= OPEN_DAYS * DAY_MS : row.deadline >= now.toISOString().slice(0, 10);
}

const later = (a: string | null, b: string | null): string | null => (a === null ? b : b === null || a >= b ? a : b);

export async function storeRequests(db: Db, marketplace: MarketplaceKey, requests: readonly PlatformRequest[], inboundEmailId: string | null): Promise<{ created: number; known: number }> {
  if (requests.length === 0) return { created: 0, known: 0 };
  const written = await db.insert<{ request_number: string }>(
    TABLE,
    requests.map((r) => ({ marketplace, request_number: r.number, title: r.title, facts: r.facts, deadline: r.deadline, url: r.url, inbound_email_id: inboundEmailId })),
    { onConflict: ['marketplace', 'request_number'], ignoreDuplicates: true, returning: 'request_number' },
  );
  const fresh = new Set(written.map((w) => w.request_number));
  const known = requests.filter((r) => !fresh.has(r.number));
  if (known.length > 0) {
    const rows = await db.select<PlatformRow & Record<string, unknown>>(TABLE, { filters: [['marketplace', 'eq', marketplace], ['request_number', 'in', known.map((r) => r.number)]], limit: known.length });
    for (const row of rows) {
      const r = known.find((k) => k.number === row.request_number) as PlatformRequest;
      const deadline = later(row.deadline, r.deadline);
      const facts: PlatformFacts = { ...r.facts, ...row.facts, ...(deadline !== row.deadline && r.facts.deadline ? { deadline: r.facts.deadline } : {}) };
      const url = row.url ?? r.url;
      const same = deadline === row.deadline && url === row.url && Object.keys(facts).length === Object.keys(row.facts).length;
      if (!same) await db.update(TABLE, { facts, deadline, url }, { filters: [['id', 'eq', row.id]] });
    }
  }
  return { created: fresh.size, known: known.length };
}

export async function getPlatformRow(db: Db, id: string): Promise<PlatformRow | null> {
  return (await db.select<PlatformRow & Record<string, unknown>>(TABLE, { filters: [['id', 'eq', id]], limit: 1 }))[0] ?? null;
}

/** Of these requests (rfqs) the ones staff made to ask partners for cost: no customer wrote them (digest/). */
export async function ownRequests(db: Db, requests: ReadonlyArray<{ id: string; source: string | null }>): Promise<Set<string>> {
  const ids = requests.filter((r) => r.source === 'techpilot').map((r) => r.id);
  const own = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await db.select<{ rfq_id: string }>(TABLE, { columns: 'rfq_id', filters: [['rfq_id', 'in', ids.slice(i, i + 100)]], limit: 100 });
    for (const r of rows) own.add(r.rfq_id);
  }
  return own;
}

/** The route of one marketplace. A mail without a readable request keeps its reason in parsed.problem. */
export function marketplaceHandler(marketplace: MarketplaceKey): RouteHandler {
  return {
    // With the switch off, such a mail is stored and shown as before.
    enabled: async (env, tenantId) => (await readFlag(env, TECHPILOT_FLAG, tenantId)).enabled,
    parse(mail) {
      const parsed = readMarketplaceMail(marketplace, mail);
      const left = parsed.unread.length;
      return { parsed, count: parsed.requests.length, what: left > 0 ? `requests (${left} more not readable)` : 'requests', unread: left };
    },
    async apply(db, parsed) {
      const r = platformReading(parsed);
      return r ? storeRequests(db, r.marketplace, r.requests, r.inbound_email_id || null) : { created: 0, known: 0 };
    },
  };
}
