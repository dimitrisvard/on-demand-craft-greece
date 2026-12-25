// "Ask partners for cost" on an offer card (roadmap WP 6.1): makes a request (rfqs) of a marketplace request, so that
// staff can ask partners as for any other one (WP 4.1). The answer finds its way back to the card (offer.ts).
//
// Rules
//   - One request per marketplace request: it has the same id, so a second press opens the first one.
//   - It has no contact address, so no mail can go to anybody from it, and no rfq_received event: nobody wrote to us.
//   - The number is the next free one of the day, as for every request. It is taken again when somebody else took the
//     same one between the reading and the writing.

import { factsOfPlatform, isMarketplace, MARKETPLACES } from '../../../shared/src/business/marketplaces';
import { recordAttribution } from '../business/records';
import type { Db } from '../db/postgrest';
import type { RfqPart } from '../db/repos/rfqs';
import { getDraft } from '../drafts/store';
import type { Ports } from '../ports/index';
import { SUBJECT_TYPE } from './offer';
import { getPlatformRow, TABLE, type PlatformRow } from './store';

const TRIES = 5;

async function nextNumber(db: Db, now: Date): Promise<string> {
  const iso = now.toISOString();
  const prefix = `RFQ-${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(0, 4)}-`;
  const rows = await db.select<{ rfq_number: string }>('rfqs', { columns: 'rfq_number', filters: [['rfq_number', 'gte', prefix], ['rfq_number', 'lt', `${prefix.slice(0, -1)}.`]], limit: 1000 });
  const used = rows.map((r) => r.rfq_number.slice(prefix.length)).filter((s) => /^\d{1,9}$/.test(s)).map(Number);
  return `${prefix}${Math.max(0, ...used) + 1}`;
}

function partOf(row: PlatformRow, number: string, now: string): RfqPart {
  const p = factsOfPlatform(row).parts[0];
  const f = row.facts;
  const size = p.size_mm?.length === 3 ? { dimensions: { x: p.size_mm[0], y: p.size_mm[1], z: p.size_mm[2] } } : {};
  return {
    id: row.id,
    rfq_id: row.id,
    product_name: `Part 1 ${number}-1`,
    description: [`Process: ${f.process ?? ''}`, `Material: ${f.material ?? ''}`, ...(f.tolerance ? [`Tolerance: ${f.tolerance}`] : []), ...(f.dimensions ? [`Size: ${f.dimensions}`] : []), `Comments: ${row.title}`].join('\n'),
    quantity: p.quantity ?? 1,
    unit_price: 0,
    total_price: 0,
    created_at: now,
    updated_at: now,
    original_values: {
      process: p.process ?? '', processLabel: f.process ?? '', material: f.material ?? '', materialLabel: f.material ?? '', surfaceTreatment: '', surfaceTreatmentLabel: '',
      tolerance: f.tolerance ?? '', toleranceLabel: f.tolerance ?? '', comments: row.title, thickness: null, needsBending: null, source: 'techpilot', attachment_refs: [], ...size,
      // quantity 0 = the mail names none (request-facts.ts reads it so).
      confidence: { quantity: p.quantity === null ? 0 : 1, material: f.material ? 1 : 0, thickness: 0 },
    },
  };
}

/** The request made of the card's marketplace request; null when the draft is not such a card. */
export async function requestOfDraft(ports: Ports, draftId: string): Promise<{ rfq_id: string; created: boolean } | null> {
  const { db } = ports;
  const draft = await getDraft(db, draftId);
  const row = draft?.subject_type === SUBJECT_TYPE && draft.subject_id ? await getPlatformRow(db, draft.subject_id) : null;
  if (!row || !isMarketplace(row.marketplace)) return null;
  if (row.rfq_id) return { rfq_id: row.rfq_id, created: false };
  const m = MARKETPLACES[row.marketplace];
  const now = ports.clock.now();
  const at = now.toISOString();
  let number = await nextNumber(db, now);
  const named = (n: string) => ({ rfq_number: n, title: `${n} - ${m.label} ${row.request_number}`, parts_details: [partOf(row, n, at)] });
  const made = await db.insert('rfqs', {
    id: row.id, tenant_id: row.tenant_id, company_name: `${m.label} ${row.request_number}`, country: row.facts.country ?? null, status: 'draft', currency: 'EUR', source: 'techpilot', version: 1,
    due_date: new Date(row.deadline ? `${row.deadline}T00:00:00Z` : now.getTime() + 7 * 86_400_000).toISOString(),
    description: `${m.label} request ${row.request_number}: ${row.title}`, inbound_email_id: row.inbound_email_id, created_at: at, updated_at: at, ...named(number),
  }, { onConflict: ['id'], ignoreDuplicates: true, returning: 'id' });
  for (let i = 0; made.length > 0 && i < TRIES; i++) {
    if ((await db.select('rfqs', { columns: 'id', filters: [['rfq_number', 'eq', number]], limit: 2 })).length < 2) break;
    number = await nextNumber(db, now);
    await db.update('rfqs', named(number), { filters: [['id', 'eq', row.id]] });
  }
  await db.update(TABLE, { rfq_id: row.id }, { filters: [['id', 'eq', row.id]] });
  await recordAttribution(db, { subject_type: 'rfq', subject_id: row.id, channel: 'techpilot' });
  return { rfq_id: row.id, created: made.length > 0 };
}
