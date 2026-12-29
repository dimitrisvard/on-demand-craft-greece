// The offer PDF of the dashboard ("Download PDF" and "Mark as Sent" on a request) and the order PDF. Both are text PDFs
// on A4 pages, drawn in the browser by the renderer the quote Workflow uses in the Worker (workers/ops/src/pdf), so there
// is one offer layout. Until 28 Dec 2026 they were screenshots of a page: about 99 MB, one page, no text (QA report P0-2).
//
// Rules
//   - The offer goes to the customer: every static text comes from the offer PDF catalogue
//     (workers/shared/src/mail/quote-pdf-messages.ts) in the language of the request; the dashboard stays English.
//   - Owner decisions of 14 Dec 2026: delivery 21 working days, a closing in the language, terms link /{lang}/terms.
//   - Total = parts + shipping, as the customer portal shows it. A part without a price prints "on request"; staff
//     see its name before the quote is sent (src/components/quotes/unpricedParts.tsx).
//   - The renderer and its fonts are loaded only when a PDF is made.

import { shownDescription } from '../../workers/shared/src/business/part-text';
import { docOfPart } from '../../workers/shared/src/business/quality-docs';
import { STANDARD_WORKING_DAYS } from '../../workers/shared/src/business/quote-options';
import { euCountryCode } from '../../workers/shared/src/business/vat';
import type { CustomerLanguage } from '../../workers/shared/src/mail/customer-messages.js';
import { quotePdfRequestLanguage, quotePdfText } from '../../workers/shared/src/mail/quote-pdf-messages';
import type { QuotePdfInput } from '../../workers/ops/src/pdf/quote-pdf';
import { personName } from './personName';

/** Language of the offer: the customer e-mails' resolver (stored request language, country, English). */
export function offerPdfLanguage(rfq: { parts_details?: unknown; country?: string | null } | null | undefined, customerCountry?: string | null): CustomerLanguage {
  return quotePdfRequestLanguage({ partsDetails: rfq?.parts_details, country: rfq?.country || customerCountry || undefined });
}

/** Name and description of a part in the offer. A quality document is stored in English for staff; the customer reads it in
 *  `lang`, laid out as in the quote Workflow's PDF (pdfLines in workers/ops/src/pdf/quote-pdf.ts). */
export function offerPdfItemText(lang: CustomerLanguage, item: { product_name?: string; description?: string | null; original_values?: unknown }): { product_name: string; description: string } {
  const doc = docOfPart(item as Record<string, unknown>);
  if (doc === null) return { product_name: item.product_name ?? '', description: item.description || '' };
  return { product_name: quotePdfText(lang, 'doc_part'), description: `${quotePdfText(lang, `doc_${doc}`)}\n${quotePdfText(lang, 'doc_scope')}` };
}

export interface OfferRfq {
  rfq_number?: string | null;
  created_at: string;
  inquiry_date?: string | null;
  country?: string | null;
  shipping_cost?: number | null;
  parts_details?: unknown;
  footer_notes?: string[] | null;
}

export interface OfferCustomer {
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
  street_address?: string | null;
  city?: string | null;
  zip_code?: string | null;
  country?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface OfferItem {
  id: string;
  product_name?: string;
  description?: string | null;
  quantity?: number | null;
  unit_price?: number | string | null;
  total_price?: number | string | null;
  notes?: string | null;
  original_values?: unknown;
}

/** The input of the offer renderer for a request as the dashboard has it. */
export function offerPdfInput(rfq: OfferRfq, offerNo: string, customer: OfferCustomer | null, items: OfferItem[], filesOf: (partId: string) => string[]): QuotePdfInput {
  const language = offerPdfLanguage(rfq, customer?.country);
  const date = new Date(rfq.created_at);
  const subtotal = items.reduce((sum, i) => sum + (Number(i.total_price) || 0), 0);
  const shipping = Number(rfq.shipping_cost) || 0;
  return {
    offer_no: offerNo,
    date,
    inquiry_date: rfq.inquiry_date ? new Date(rfq.inquiry_date) : date,
    buyer: {
      company: customer?.company_name ?? null,
      name: personName(customer?.first_name, customer?.last_name) || null,
      address_lines: [customer?.street_address ?? '', [customer?.zip_code, customer?.city].filter(Boolean).join(' ')],
      country: customer?.country ?? null,
      phone: customer?.phone ?? null,
      email: customer?.email ?? null,
    },
    lines: items.map((i, n) => ({
      pos: n + 1,
      ...offerPdfItemText(language, i),
      files: filesOf(i.id),
      qty: i.quantity ?? 0,
      unit_price: Number(i.unit_price) > 0 ? Number(i.unit_price) : null,
      total: Number(i.unit_price) > 0 ? Number(i.total_price) || 0 : null,
      note: i.notes || null,
    })),
    subtotal,
    shipping,
    total_net: subtotal + shipping,
    vat_mode: euCountryCode(rfq.country || customer?.country) === 'GR' ? 'to_be_confirmed' : 'intra_community_notice',
    language,
    ...(rfq.footer_notes?.length ? { footer_notes: rfq.footer_notes } : {}),
  };
}

/** The offer PDF. */
export async function renderOfferPdf(input: QuotePdfInput): Promise<Uint8Array> {
  const { renderQuotePdf } = await import('../../workers/ops/src/pdf/quote-pdf');
  return (await renderQuotePdf(input)).bytes;
}

export interface OrderPdfInput {
  order_id: string;
  title: string;
  date: string;
  start_date: string | null;
  delivery_date: string | null;
  status: string;
  /** null on the copy of a production partner. */
  buyer: { name: string; company: string; address_lines: string[]; country: string } | null;
  partner: string;
  customer_po: string | null;
  payment_terms: string;
  items: Array<{ product_name: string; description: string; quantity: number; files: string[] }>;
}

const day = (iso: string | null): string => (iso ? new Date(iso).toISOString().slice(0, 10) : 'Not set');

/** The order PDF for production. It has never carried prices: partners get the same document. The delivery time is the
 *  date of the order, which can be earlier than the standard time. */
export async function renderOrderPdf(o: OrderPdfInput): Promise<Uint8Array> {
  const l = await import('../../workers/ops/src/pdf/layout');
  const c = await l.createDocument({ title: `Purchase order ${o.order_id}`, date: new Date(o.date) });
  const box = l.contentBox();
  const first = l.addPage(c);
  if (c.logo) {
    const size = c.logo.scaleToFit(55 * l.MM, 18 * l.MM);
    first.page.drawImage(c.logo, { x: box.left, y: first.y - size.height, width: size.width, height: size.height });
  }
  first.page.drawText('PURCHASE ORDER', { x: box.left, y: first.y - 28 * l.MM, size: 20, font: c.fonts.bold, color: l.COLORS.dark });
  const meta = l.drawKeyValueBox(c, first, [
    { label: 'Order ID', value: o.order_id },
    { label: 'Order date', value: day(o.date) },
    { label: 'Start date', value: day(o.start_date) },
    { label: 'Delivery date', value: day(o.delivery_date) },
    { label: 'Status', value: o.status.toUpperCase() },
  ], { width_mm: 78, row_mm: 5.6 });
  let at = { page: meta.page, y: Math.min(meta.y, first.y - 34 * l.MM) };
  at = l.drawParagraph(c, at, o.title, { bold: true });
  if (o.customer_po) at = l.drawParagraph(c, at, `Customer PO: ${o.customer_po}`);
  if (o.partner) at = l.drawParagraph(c, at, `Production partner: ${o.partner}`);
  if (o.buyer) {
    const b = o.buyer;
    at = l.drawInfoBox(c, at, { title: 'BUYER', lines: [b.company || b.name, ...(b.company && b.name ? [b.name] : []), ...b.address_lines, b.country].map((x) => x.trim()).filter((x) => x && x !== ','), width_mm: 87, size: 8.5 }).cursor;
  }
  at = l.drawTable(c, l.gap(c, at, 1), {
    columns: [
      { label: '#', width_mm: 8 },
      { label: 'ITEM', width_mm: 36 },
      { label: 'DESCRIPTION', width_mm: 72 },
      { label: 'FILES', width_mm: 48 },
      { label: 'QTY', width_mm: 16, align: 'right' },
    ],
    rows: o.items.map((i, n) => [String(n + 1), i.product_name, shownDescription(i.description).split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join('\n'), i.files.join('\n') || '-', String(i.quantity)]),
    boldColumns: [1, 4],
  });
  at = l.drawTable(c, at, {
    columns: [{ label: 'DELIVERY TIME', width_mm: 45 }, { label: 'SHIPPING TERMS', width_mm: 45 }, { label: 'PAYMENT TERMS', width_mm: 90 }],
    rows: [[o.delivery_date ? `By ${day(o.delivery_date)}` : `${STANDARD_WORKING_DAYS} working days`, 'CIP', o.payment_terms]],
  });
  at = l.drawParagraph(c, at, `All prices and shipping costs are provided separately. If you have any questions, call us at ${l.SELLER.phone}.`);
  l.drawParagraph(c, at, 'This order is subject to our general terms and conditions: https://www.micronshub.eu/en/terms', { size: 7, color: l.COLORS.greyText });
  return l.saveDocument(c);
}

/** Base64 of the bytes, for a mail body. */
export function bytesToBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
