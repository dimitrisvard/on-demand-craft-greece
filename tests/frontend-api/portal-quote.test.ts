// Customer portal rules (src/components/customer-portal/portalQuote.ts): plain-word statuses, when "Accept" shows,
// when parts can be edited, the VAT line and the totals. Every value is synthetic.
import {
  canAccept, canEditParts, euCountryCode, isOfferExpired, partsWithoutPrices, portalStatusOf, quoteTotals, statusLabel, vatLabel,
  vatTreatment, type PortalRfq, type QuoteOffer,
} from '@/components/customer-portal/portalQuote';

const t = (_k: string, fallback: string, o?: Record<string, unknown>) =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(o?.[k] ?? ''));
const NOW = new Date('2026-12-13T10:00:00Z');
const priced = [{ id: 'p1', quantity: 20, unit_price: 18.9, total_price: 378 }];
const unpriced = [{ id: 'p1', quantity: 20, unit_price: 0, total_price: 0 }];
const offer = (valid_until: string): QuoteOffer => ({ quote_version: 1, offer_date: '2026-12-01', valid_until, sent_at: '2026-12-01T10:00:00Z', pdf_emailed: true });
const rfq = (o: Partial<PortalRfq>): PortalRfq => ({ id: 'r1', status: 'sent', parts_details: priced, ...o });

describe('portalStatusOf', () => {
  it('maps every stored status to one plain word', () => {
    expect(portalStatusOf(rfq({ status: 'draft' }), null, NOW)).toBe('received');
    expect(portalStatusOf(rfq({ status: 'received' }), null, NOW)).toBe('reviewing');
    expect(portalStatusOf(rfq({ status: 'sent', parts_details: unpriced }), null, NOW)).toBe('reviewing');
    expect(portalStatusOf(rfq({ status: 'sent' }), null, NOW)).toBe('quote_ready');
    expect(portalStatusOf(rfq({ status: 'sent' }), offer('2026-12-13'), NOW)).toBe('quote_ready');
    expect(portalStatusOf(rfq({ status: 'sent' }), offer('2026-12-12'), NOW)).toBe('expired');
    expect(portalStatusOf(rfq({ status: 'approved' }), null, NOW)).toBe('accepted');
    expect(portalStatusOf(rfq({ status: 'rejected' }), null, NOW)).toBe('declined');
    expect(portalStatusOf(rfq({ status: 'something_new' }), null, NOW)).toBe('received');
    expect(portalStatusOf(rfq({ parts_details: JSON.stringify(priced) }), null, NOW)).toBe('quote_ready');
  });

  it('has a label for every status', () => {
    expect(['received', 'reviewing', 'quote_ready', 'accepted', 'declined', 'expired'].map((s) => statusLabel(s as never, t)))
      .toEqual(['Received', 'Being reviewed', 'Quote ready', 'Accepted', 'Declined', 'Expired']);
  });
});

describe('canAccept and canEditParts', () => {
  it('offers Accept only for a priced, quoted, unexpired quote', () => {
    expect(canAccept(rfq({}), null, NOW)).toBe(true);
    expect(canAccept(rfq({ parts_details: unpriced }), null, NOW)).toBe(false);
    expect(canAccept(rfq({}), offer('2026-12-01'), NOW)).toBe(false);
    expect(canAccept(rfq({ status: 'received' }), null, NOW)).toBe(false);
    expect(canAccept(rfq({ status: 'approved' }), null, NOW)).toBe(false);
  });

  it('allows part edits before anything is priced only', () => {
    expect(canEditParts(rfq({ status: 'draft', parts_details: unpriced }))).toBe(true);
    expect(canEditParts(rfq({ status: 'received', parts_details: unpriced }))).toBe(true);
    expect(canEditParts(rfq({ status: 'received', parts_details: priced }))).toBe(false);
    expect(canEditParts(rfq({ status: 'sent', parts_details: unpriced }))).toBe(false);
    expect(canEditParts(rfq({ status: 'approved', parts_details: priced }))).toBe(false);
  });

  it('strips every price key from copied parts', () => {
    expect(partsWithoutPrices([{ id: 'a', quantity: 2, unit_price: 3, total_price: 6, ...({ price: 1, unitPrice: 2, totalPrice: 3 } as object) }]))
      .toEqual([{ id: 'a', quantity: 2 }]);
  });

  it('treats a malformed date as no validity', () => {
    expect(isOfferExpired(offer('soon'), NOW)).toBe(false);
    expect(isOfferExpired(null, NOW)).toBe(false);
  });
});

describe('VAT', () => {
  it('recognises EU member states by code and English name, Greece also as EL', () => {
    expect(euCountryCode('Greece')).toBe('GR');
    expect(euCountryCode('EL')).toBe('GR');
    expect(euCountryCode('gr')).toBe('GR');
    expect(euCountryCode('Ελλάδα')).toBe('GR');
    expect(euCountryCode('Germany')).toBe('DE');
    expect(euCountryCode('Czech Republic')).toBe('CZ');
    expect(euCountryCode('Norway')).toBeNull();
    expect(euCountryCode('')).toBeNull();
  });

  it('Greek customers 24%, EU businesses with a VAT ID reverse charge, everyone else on the invoice', () => {
    expect(vatTreatment('Greece', null)).toEqual({ kind: 'greek', rate: 0.24 });
    expect(vatTreatment('Greece', 'EL123')).toEqual({ kind: 'greek', rate: 0.24 });
    expect(vatTreatment('Germany', 'DE123456789')).toEqual({ kind: 'reverse_charge' });
    expect(vatTreatment('Germany', '  ')).toEqual({ kind: 'on_invoice' });
    // What cannot be a number of that member state is no reason to leave the VAT out.
    for (const id of ['DE1', 'N/A', 'EL803129638']) expect(vatTreatment('Germany', id), id).toEqual({ kind: 'on_invoice' });
    expect(vatTreatment('Norway', 'NO123')).toEqual({ kind: 'on_invoice' });
    expect(vatTreatment(null, null)).toEqual({ kind: 'on_invoice' });
    expect(vatLabel({ kind: 'greek', rate: 0.24 }, t)).toBe('VAT 24%');
    expect(vatLabel({ kind: 'on_invoice' }, t)).toBe('VAT calculated on the invoice');
  });

  it('computes totals from the parts and the delivery cost', () => {
    expect(quoteTotals(rfq({ country: 'Greece', shipping_cost: 34 }))).toEqual({
      subtotal: 378, delivery: 34, net: 412, vat: { kind: 'greek', rate: 0.24 }, vatAmount: 98.88, gross: 510.88,
    });
    expect(quoteTotals(rfq({ country: 'Germany', vat_id: 'DE123456789', shipping_cost: 0 }))).toMatchObject({ delivery: null, net: 378, vatAmount: 0, gross: 378 });
    expect(quoteTotals(rfq({ country: 'Norway' }))).toMatchObject({ net: 378, vatAmount: null, gross: null });
  });
});
