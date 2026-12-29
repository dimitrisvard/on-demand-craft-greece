// Reads what a customer may see of his orders and parts (roadmap WP 8.1). The parts library is loadParts(); roadmap
// WP 10.8 (drawings a customer keeps) builds on it.
//
// Rules
//   - Requests, files, orders and order items are read as the customer: through the data engine with ownContext(), so the
//     row policies of the data plane (policy/rules.ts, class customer) decide which rows exist for him. The context is
//     cut down to the customer class: somebody who is also staff or a partner sees his own customer rows here, no more.
//   - Tables a browser cannot read (hashes, quotes, events) are read by the server, only for the ids found that way, and
//     only named fields leave this file: never a partner, a cost, a note or an unsent quote.
//   - A DXF our own nesting stored until December 2026 is left out (withoutOwnFlatPatterns).
//   - Bounded: the newest LIBRARY_REQUESTS requests of an account.

import { partsLibrary, realParts, type LibraryFile, type LibraryItem, type LibraryOffer, type LibraryOrder, type LibraryRfq, type LibrarySent, type PartsLibrary } from '../../../shared/src/business/customer-area';
import type { DataEngine } from '../../../shared/src/data/engine';
import { parseSelect } from '../../../shared/src/data/query/parse-select';
import type { AuthContext, SqlDriver } from '../../../shared/src/data/types';
import { withoutOwnFlatPatterns } from '../../../shared/src/business/request-facts';
import { filterCondition } from '../db/d1';
import type { Filter } from '../db/postgrest';

export const LIBRARY_REQUESTS = 500;
const ROWS = 5000;

/** The caller as a customer and nothing else; null for anybody who is not signed in. */
export function ownContext(auth: AuthContext | null): AuthContext | null {
  if (!auth || auth.principal.kind !== 'user' || !auth.uid) return null;
  return { ...auth, roles: [], staff: false, admin: false, superAdmin: false, partner: false, partnerIds: [], tenantIds: [], tenantAdminIds: [] };
}

/** Rows of a table as this customer. */
export async function ownRows<T>(engine: DataEngine, own: AuthContext, table: 'orders' | 'order_items' | 'rfqs' | 'rfq_files', columns: string, filters: readonly Filter[], limit = ROWS): Promise<T[]> {
  if (own.customerIds.length === 0) return [];
  const newest = table === 'order_items' ? [] : [{ column: 'created_at', desc: true, nulls: null }];
  const r = await engine.select(table, { select: parseSelect(columns), where: filters.map(filterCondition), order: [...newest, { column: 'id', desc: false, nulls: null }], limit, offset: null, count: false, single: false, head: false }, own);
  return r.rows as T[];
}

/** The parts library of one customer: every part file that was ever quoted or ordered, by exact hash. */
export async function loadParts(engine: DataEngine, driver: SqlDriver, own: AuthContext): Promise<PartsLibrary> {
  const rfqs = await ownRows<LibraryRfq>(engine, own, 'rfqs', 'id,rfq_number,status,currency,created_at,updated_at,parts_details', [], LIBRARY_REQUESTS);
  if (rfqs.length === 0) return { parts: [], pending: 0, unavailable: 0 };
  const [stored, orders, items] = await Promise.all([
    ownRows<LibraryFile & { file_type: string | null; source: string | null }>(engine, own, 'rfq_files', 'id,rfq_id,part_id,file_name,file_path,sha256,file_type,source', []),
    ownRows<LibraryOrder>(engine, own, 'orders', 'id,rfq_id,po_number,status,currency,created_at', []),
    ownRows<LibraryItem>(engine, own, 'order_items', 'order_id,product_name,quantity,unit_price', []),
  ]);
  // Without the patterns our own old nesting stored: some are wrong, and the customer did not send them.
  const ofRequest = new Map<string, typeof stored>();
  for (const f of stored) { const list = ofRequest.get(f.rfq_id); if (list) list.push(f); else ofRequest.set(f.rfq_id, [f]); }
  const files = rfqs.flatMap((r) => withoutOwnFlatPatterns(ofRequest.get(r.id) ?? [], realParts(r.parts_details))).map(({ file_type: _type, source: _source, ...f }) => f);
  const ids = JSON.stringify(rfqs.map((r) => r.id));
  const [offers, sent, prices, hashes] = await Promise.all([
    driver.all({
      sql: 'SELECT q."rfq_id", q."offer_date", q."created_at", q."pricing" FROM "quote_workflows" q WHERE q."rfq_id" IN (SELECT value FROM json_each(?)) AND q."sent_at" IS NOT NULL AND q."status" <> \'cancelled\''
        + ' ORDER BY q."quote_version", q."created_at"',
      params: [ids],
    }),
    driver.all({ sql: 'SELECT "subject_id" AS "rfq_id", max("created_at") AS "created_at" FROM "business_events" WHERE "type" = \'quote_sent\' AND "subject_type" = \'rfq\' AND "subject_id" IN (SELECT value FROM json_each(?)) GROUP BY "subject_id"', params: [ids] }),
    driver.all({ sql: 'SELECT "rfq_id", "sent_at" AS "created_at", "currency", "prices" FROM "quote_sent_prices" WHERE "rfq_id" IN (SELECT value FROM json_each(?))', params: [ids] }),
    driver.all({ sql: 'SELECT "file_id", "sha256", "state" FROM "rfq_file_hashes" WHERE "file_id" IN (SELECT value FROM json_each(?))', params: [JSON.stringify(files.map((f) => f.id))] }),
  ]);
  const hash = new Map(hashes.rows.map((h) => [String(h.file_id), h]));
  return partsLibrary({
    rfqs, orders, items,
    files: files.map((f) => {
      const h = hash.get(f.id);
      return f.sha256 || !h ? f : h.state === 'ok' ? { ...f, sha256: String(h.sha256) } : { ...f, unavailable: true };
    }),
    // Ascending by version: the last one of a request wins.
    offers: offers.rows as unknown as LibraryOffer[],
    sent: [...sent.rows, ...prices.rows] as unknown as LibrarySent[],
  });
}
