// "Reorder" (roadmap WP 8.1): the payload of the new quote request, made from an order the customer owns.
//
// Rules
//   - Parts come from the request of the order through partsWithoutPrices(), the function the portal copies a request with:
//     no price, no line we added ourselves. Quantities are the ordered ones where an order item names the part without
//     doubt. An order without a request (entered by staff) gives its items, without files.
//   - A part of the page "Part no longer available?" (WP 10.7) keeps its mark, and an item whose text comes from one gets it
//     again: the new request has no answer to the safety question, so a person has to look at it (business/replacement.ts).
//   - Contact and address are copied from the earlier request. Dates, delivery speed, notes and the customer's own request
//     number are not: they belonged to the earlier job. Nor are the purchase order, its payment term, the result of the VAT
//     check (roadmap WP 8.2) and the quality documents (WP 4.5): the customer names them again for the new job.
//   - It is a request: no order, no price and no promise. Staff see that it is a reorder and quote it fast.

import { partsWithoutPrices, type PortalPart } from '../../../../src/components/customer-portal/portalQuote';
import { orderedQuantity, realItems, realParts, type LibraryItem } from '../../../shared/src/business/customer-area';
import { isReplacementText, REPLACEMENT_SOURCE } from '../../../shared/src/business/replacement-part';
import { partKey, reorderPartId } from './files';

export interface ReorderSource {
  rfq: Record<string, unknown> | null;
  items: ReadonlyArray<LibraryItem & { description?: string | null }>;
  customer: Record<string, unknown> | null;
  language: string;
}

export const COPIED_COLUMNS = ['company_name', 'vat_id', 'address', 'city', 'zip_code', 'country', 'contact_first_name', 'contact_last_name', 'contact_position', 'contact_email', 'contact_phone', 'mobile'] as const;

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

export async function reorderPayload(reorderId: string, s: ReorderSource, now: Date): Promise<Record<string, unknown> | null> {
  const at = now.toISOString();
  const old = s.rfq ? realParts(s.rfq.parts_details) : [];
  const stamp = async (key: string | number, part: Record<string, unknown>) => ({
    ...part, id: await reorderPartId(reorderId, key), created_at: at, updated_at: at,
    original_values: { ...(typeof part.original_values === 'object' && part.original_values !== null ? part.original_values : {}), language: s.language },
  });
  const parts = old.length > 0
    ? await Promise.all(old.map(async (p, i) => {
        const [clean] = partsWithoutPrices([p as PortalPart]);
        return clean ? stamp(partKey(p, i), { ...clean, quantity: orderedQuantity(p, old, s.items) ?? p.quantity ?? 1 }) : null;
      }))
    : await Promise.all(realItems(s.items).map((i, n) => stamp(n, { description: [text(i.product_name), text(i.description)].filter(Boolean).join('\n'), quantity: i.quantity ?? 1, ...(isReplacementText(i.description) ? { original_values: { source: REPLACEMENT_SOURCE } } : {}) })));
  const kept = parts.filter((p) => p !== null);
  if (kept.length === 0) return null;
  const c = s.customer ?? {};
  const contact = s.rfq
    ? Object.fromEntries(COPIED_COLUMNS.map((k) => [k, s.rfq?.[k] ?? null]))
    : { company_name: c.company_name, vat_id: c.vat_tax_id, address: c.address, city: c.city, zip_code: c.zip_code, country: c.country, contact_first_name: c.first_name, contact_last_name: c.last_name, contact_phone: c.phone };
  return { ...contact, contact_email: text(s.rfq?.contact_email) ?? text(c.email) ?? null, language: s.language, is_order: false, parts: kept };
}
