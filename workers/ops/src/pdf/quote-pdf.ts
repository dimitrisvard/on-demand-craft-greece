// Quote (offer) PDF of the quote Workflow, rendered in the Worker with pdf-lib: the blocks of the dashboard offer
// template (src/pages/RfqDetails.tsx:1134-1344): logo and seller block, OFFER title with the meta box (offer no.,
// date, inquiry date, valid until), BILL TO / SUPPLIED BY, greeting, line table, totals, pricing note, conditions,
// the VAT notice, closing and signature; the footer band and top bar on every page (pdf/layout.ts).
//
// Rules
//   - Deterministic: the document date is the quote's date (fixed per quote version), so re-rendering the same
//     version from the same data gives the same bytes and the same pdf_sha256.
//   - Valid until = offer date + 14 days; offer no. = RFQ number, plus ' v<n>' from version 2 on.
//   - Lines without a price print 'on request' (a draft for staff); a quote is only sent when every line is priced.
//   - VAT: customers outside Greece get the template's intra-Community notice and 'VAT (0%)'; customers in Greece get
//     'VAT 24 %: to be confirmed' and no intra-Community notice (no tax amount is computed here).
//   - A quote with choices (roadmap WP 2.4) has a second table under the totals: every quantity and delivery speed on offer
//     with its prices. The first table and the totals stay those of the requested quantities. The table is made of
//     lineOffer(): no cost, margin or source of a price can get here.
//   - renderForwardPdf(): the same quote for a design office to pass on (roadmap WP 10.8). Its input is SharedQuote, the one
//     list of fields that may leave (shared/src/business/quote-share.ts), and nothing else: no customer, file name, note, cost,
//     target price or VAT row can be printed, because none can be handed over. forwardInput() is that translation. Its
//     shipping is null when the quote has none on it: then no row, as on the shared page, and never 'on request'.
//   - Every text is drawn as plain text (no HTML); the customer's own contact data appears only in BILL TO.
//   - Language (rebuild step fix-pdf, owner 14 Dec 2026): every static text comes from the offer PDF catalogue
//     (workers/shared/src/mail/quote-pdf-messages.ts) in `language` (the customer e-mails' resolver: the language
//     stored with the request, then the country's, then English). The delivery time stays 21 working days, the VAT
//     notices are faithful translations of the English text, each language has its own closing and the terms link
//     is https://www.micronshub.eu/{lang}/terms. Customer data (names, part names, descriptions) is printed as given.

import { sha256hex } from '../agents/ids';
import { hasChoices, lineOffer, OFFER_VALID_DAYS, offerMinimum, roundMoney as round2, type OfferOption } from '../../../shared/src/business/quote-options';
import type { SharedQuote } from '../../../shared/src/business/quote-share';
// Not from ../pricing/calc: the dashboard bundles this file, and a browser needs none of the price rules.
import type { PricingV1 } from '../pricing/types';
import { customerLanguage, customerText, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import {
  DELIVERY_WORKING_DAYS,
  quotePdfConditions,
  quotePdfLanguage,
  quotePdfTermsUrl,
  quotePdfText,
  type QuotePdfKey,
  type QuotePdfVars,
} from '../../../shared/src/mail/quote-pdf-messages';
import type { PDFFont } from 'pdf-lib';
import {
  COLORS,
  MM,
  SELLER,
  addPage,
  contentBox,
  createDocument,
  drawInfoBox,
  drawKeyValueBox,
  drawParagraph,
  drawTable,
  ensureSpace,
  fitText,
  gap,
  saveDocument,
  textWidth,
  type Cursor,
  type FooterColumn,
  type TableColumn,
} from './layout';

export const VALIDITY_DAYS = OFFER_VALID_DAYS;
const DAY_MS = 86_400_000;

/**
 * Conditions of the offer in English, as the cover e-mail prompt reads them (quote.ts coverContent). The PDF prints
 * them in its own language (quotePdfConditions); owner 14 Dec 2026: keep 21 working days.
 */
export const DEFAULT_CONDITIONS = Object.freeze({
  delivery_time: `${DELIVERY_WORKING_DAYS} working days`,
  shipping_terms: 'CIP',
  payment_terms: '14 days net',
  validity_days: '14 days',
});

/** Phone number printed in the VAT notices. */
const CONTACT_PHONE = '+30 697 007 7401';
const SELLER_VAT_ID = 'EL803129638';

export interface QuotePdfLine {
  pos: number;
  product_name: string;
  description: string;
  files: string[];
  qty: number;
  unit_price: number | null;
  total: number | null;
  note?: string | null;
}

export interface QuotePdfOptions {
  lines: Array<{ pos: number; product_name: string; options: OfferOption[] }>;
  /** The minimum order value when a choice can fall below it. */
  minimum: number | null;
}

export interface QuotePdfInput {
  offer_no: string;
  /** Offer date: also the PDF creation and modification date. */
  date: Date;
  inquiry_date: Date;
  buyer: {
    company: string | null;
    name: string | null;
    address_lines: string[];
    country: string | null;
    phone: string | null;
    email: string | null;
  };
  lines: QuotePdfLine[];
  subtotal: number;
  shipping: number | null;
  total_net: number | null;
  vat_mode: PricingV1['vat']['mode'];
  /** What the customer can choose from; absent or null = the PDF without that table. */
  options?: QuotePdfOptions | null;
  /** Language of the static texts (one of the 14 site languages; anything else prints English). */
  language?: string | null;
  /** Condition values as printed; default: the standard conditions in `language`. */
  conditions?: typeof DEFAULT_CONDITIONS;
  /** Footer notes as printed; default: the standard notes in `language`. */
  footer_notes?: readonly string[];
}

export interface RenderedPdf {
  bytes: Uint8Array;
  pages: number;
  sha256: string;
}

/** Offer number of a quote version. */
export function offerNumber(rfqNumber: string, version: number): string {
  return version > 1 ? `${rfqNumber} v${version}` : rfqNumber;
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function money(n: number | null): string {
  return n === null ? '-' : round2(n).toFixed(2);
}

/** Description lines as the template shows them (pre-line), without empty lines. */
function descriptionText(d: string): string {
  return String(d ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

/** The PDF lines of a pricing: one per quote line, plus the minimum-order surcharge when there is one (in `language`).
 *  The name of a quality document stands in the wide column: the part column would break its words. */
export function pdfLines(pricing: PricingV1, language?: string | null): QuotePdfLine[] {
  const lines: QuotePdfLine[] = pricing.lines.map((l, i) => ({
    pos: i + 1,
    product_name: l.document ? quotePdfText(language, 'doc_part') : l.product_name,
    description: l.document ? `${quotePdfText(language, `doc_${l.document}`)}\n${quotePdfText(language, 'doc_scope')}` : l.description,
    files: l.files,
    qty: l.qty,
    unit_price: l.unit_price,
    total: l.line_total,
    note: l.override?.note ?? null,
  }));
  if (pricing.min_order_surcharge !== null && pricing.min_order_surcharge > 0) {
    lines.push({ pos: lines.length + 1, product_name: quotePdfText(language, 'surcharge_name'), description: quotePdfText(language, 'surcharge_desc'), files: [], qty: 1, unit_price: pricing.min_order_surcharge, total: pricing.min_order_surcharge });
  }
  return lines;
}

/** The options table of a pricing, or null when there is nothing to choose. Lines without a choice are not in it. */
export function pdfOptions(pricing: PricingV1): QuotePdfOptions | null {
  if (!hasChoices(pricing)) return null;
  const offer = pricing.lines.map(lineOffer);
  return {
    lines: pricing.lines.flatMap((l, i) => (offer[i].options.length > 1 ? [{ pos: i + 1, product_name: l.product_name, options: offer[i].options }] : [])),
    minimum: offerMinimum(offer, pricing.basis?.min_order_value ?? null),
  };
}

/** Seller lines under the name in the header, in `lang`. */
function sellerLines(lang: CustomerLanguage): string[] {
  const t = (k: QuotePdfKey, v?: QuotePdfVars) => quotePdfText(lang, k, v);
  return [SELLER.lines[0], t('seller_city'), t('tel', { phone: CONTACT_PHONE }), SELLER.lines[3], t('vat_id', { id: SELLER_VAT_ID })];
}

/** SUPPLIED BY lines, in `lang`. */
function sellerContact(lang: CustomerLanguage): string[] {
  const t = (k: QuotePdfKey, v?: QuotePdfVars) => quotePdfText(lang, k, v);
  return [t('seller_attn', { name: SELLER.signature }), t('role'), SELLER.contact[2], t('seller_city'), t('tel', { phone: CONTACT_PHONE }), SELLER.contact[5]];
}

/** Footer band columns, in `lang` (company name, address, bank, IBAN and SWIFT are not translated). */
export function footerColumns(lang: CustomerLanguage): FooterColumn[] {
  const t = (k: QuotePdfKey, v?: QuotePdfVars) => quotePdfText(lang, k, v);
  return [
    { title: t('f_company'), lines: [SELLER.name, 'Industrial Area Street B No. 4', t('footer_city')] },
    { title: t('f_register'), lines: [t('country'), t('vat_id', { id: SELLER_VAT_ID }), 'GEMI: 169893827000'] },
    { title: t('f_management'), lines: [SELLER.signature, t('role'), 'info@micronshub.eu'] },
    { title: t('f_bank'), lines: ['National Bank of Greece', 'GR49 0110 2040 0000 2040 0891 170', 'SWIFT/BIC: ETHNGRAA'] },
  ];
}

function drawHeader(c: Awaited<ReturnType<typeof createDocument>>, at: Cursor, lang: CustomerLanguage): Cursor {
  const box = contentBox();
  const top = at.y;
  let logoBottom = top;
  if (c.logo) {
    const dims = c.logo.scaleToFit(55 * MM, 18 * MM);
    at.page.drawImage(c.logo, { x: box.left, y: top - dims.height, width: dims.width, height: dims.height });
    logoBottom = top - dims.height;
  }
  let y = top - 4 * MM;
  const name = SELLER.name;
  at.page.drawText(name, { x: box.right - textWidth(c.fonts.bold, name, 11.5), y, size: 11.5, font: c.fonts.bold, color: COLORS.dark });
  for (const line of sellerLines(lang)) {
    y -= 3.9 * MM;
    const text = fitText(c.fonts.regular, line, 8.5, 90 * MM);
    at.page.drawText(text, { x: box.right - textWidth(c.fonts.regular, text, 8.5), y, size: 8.5, font: c.fonts.regular, color: COLORS.greyText });
  }
  const bottom = Math.min(logoBottom, y - 3 * MM);
  at.page.drawRectangle({ x: box.left, y: bottom - 2 * MM, width: box.width, height: 0.7 * MM, color: COLORS.teal });
  return { page: at.page, y: bottom - 4 * MM };
}

const TABLE_LABEL_SIZE = 8.5;
const CELL_PAD_MM = 1.6;

/**
 * Column widths so that no word of a header label is broken: a column narrower than its longest label word plus
 * padding grows, and the flexible column (DESCRIPTION) gives the room back. The English labels fit the template
 * widths, so the English table is unchanged; longer words (MENGE, EINZELPREIS, MNOŽSTVÍ ...) get their room.
 */
export function widenForLabels(font: PDFFont, columns: TableColumn[], flexible: number): TableColumn[] {
  const out = columns.map((col) => ({ ...col }));
  for (const [i, col] of out.entries()) {
    if (i === flexible) continue;
    const longest = Math.max(...col.label.split(/\s+/).map((w) => textWidth(font, w, TABLE_LABEL_SIZE)));
    const needed = Math.ceil((longest / MM + 2 * CELL_PAD_MM + 0.5) * 2) / 2;
    if (needed > col.width_mm) {
      out[flexible].width_mm -= needed - col.width_mm;
      col.width_mm = needed;
    }
  }
  return out;
}

/** What the PDF for passing on prints: the lines and sums of a shared quote. */
export interface ForwardPdfInput {
  offer_no: string;
  /** Last valid day; null for a quote without a stored validity. */
  valid_until: string | null;
  /** Without files and note: the shared quote has none. */
  lines: Array<Omit<QuotePdfLine, 'files' | 'note'>>;
  options: QuotePdfOptions | null;
  subtotal: number;
  shipping: number | null;
  total_net: number;
  language: string | null;
}

/** null when the quote is not in EUR: the texts of the PDF say that every price is. */
export function forwardInput(q: SharedQuote, language: string | null): ForwardPdfInput | null {
  if (q.currency !== 'EUR') return null;
  const t = (k: QuotePdfKey) => quotePdfText(language, k);
  const name = (l: SharedQuote['lines'][number], i: number): string => l.name ?? customerText(customerLanguage(language), 'quote_share', 'part', { count: i + 1 });
  return {
    offer_no: q.number ?? '-',
    valid_until: q.valid_until,
    lines: q.lines.map((l, i) => {
      const [product_name, description] = l.kind === 'part' ? [name(l, i), [...l.specs, ...(l.thickness ? [`${l.thickness} mm`] : [])].join('\n')]
        : l.kind === 'surcharge' ? [t('surcharge_name'), t('surcharge_desc')] : [t('doc_part'), `${t(`doc_${l.kind}`)}\n${t('doc_scope')}`];
      return { pos: i + 1, product_name, description, qty: l.quantity, unit_price: l.unit_price, total: l.total_price };
    }),
    options: q.lines.some((l) => l.options)
      ? {
        lines: q.lines.flatMap((l, i) => (l.options ? [{ pos: i + 1, product_name: name(l, i), options: l.options as OfferOption[] }] : [])),
        minimum: q.min_order_value,
      }
      : null,
    subtotal: q.subtotal,
    shipping: q.shipping,
    total_net: q.total_net,
    language,
  };
}

/** The quote for passing on; `date` is only the date of the file. */
export function renderForwardPdf(i: ForwardPdfInput, date: Date): Promise<RenderedPdf> {
  return render({
    offer_no: i.offer_no, date, inquiry_date: date, buyer: { company: null, name: null, address_lines: [], country: null, phone: null, email: null },
    lines: i.lines.map((l) => ({ ...l, files: [] })), options: i.options, subtotal: i.subtotal, shipping: i.shipping, total_net: i.total_net, vat_mode: 'intra_community_notice', language: i.language,
  }, { valid_until: i.valid_until });
}

/** Renders the offer PDF. */
export const renderQuotePdf = (i: QuotePdfInput): Promise<RenderedPdf> => render(i, null);

/** `forward`: for renderForwardPdf(): without customer, dates of the request, files, VAT and the words to the customer. */
async function render(i: QuotePdfInput, forward: { valid_until: string | null } | null): Promise<RenderedPdf> {
  const lang = quotePdfLanguage(i.language);
  const t = (k: QuotePdfKey, v?: QuotePdfVars) => quotePdfText(lang, k, v);
  const conditions = i.conditions ?? quotePdfConditions(lang);
  const c = await createDocument({ title: t('doc_title', { no: i.offer_no }), date: i.date, footer: footerColumns(lang) });
  const box = contentBox();
  let at = drawHeader(c, addPage(c), lang);

  // OFFER title and meta box
  const titleTop = at.y;
  at.page.drawText(fitText(c.fonts.bold, t('title'), 26, 100 * MM), { x: box.left, y: titleTop - 10 * MM, size: 26, font: c.fonts.bold, color: COLORS.dark });
  at.page.drawText(fitText(c.fonts.bold, t('subtitle'), 10, 95 * MM), { x: box.left, y: titleTop - 16 * MM, size: 10, font: c.fonts.bold, color: COLORS.teal });
  const validUntil = new Date(i.date.getTime() + VALIDITY_DAYS * DAY_MS);
  at = drawKeyValueBox(c, at, forward ? [
    { label: t('offer_no'), value: i.offer_no },
    ...(forward.valid_until ? [{ label: t('valid_until'), value: forward.valid_until }] : []),
  ] : [
    { label: t('offer_no'), value: i.offer_no },
    { label: t('date'), value: isoDate(i.date) },
    { label: t('inquiry_date'), value: isoDate(i.inquiry_date) },
    { label: t('valid_until'), value: isoDate(validUntil) },
  ], { width_mm: 78, row_mm: 5.6 });
  at = { page: at.page, y: Math.min(at.y, titleTop - 20 * MM) };

  // BILL TO / SUPPLIED BY
  const name = (i.buyer.name ?? '').trim();
  const company = (i.buyer.company ?? '').trim();
  const buyerTitle = company || name || t('customer_anon');
  const billTo = [buyerTitle];
  if (name && company) billTo.push(t('attn', { name }));
  billTo.push(...i.buyer.address_lines.map((l) => l.trim()).filter(Boolean));
  if (i.buyer.country?.trim()) billTo.push(i.buyer.country.trim());
  if (i.buyer.phone?.trim()) billTo.push(t('tel', { phone: i.buyer.phone.trim() }));
  if (i.buyer.email?.trim()) billTo.push(i.buyer.email.trim());
  const half = (box.width / MM - 6) / 2;
  const suppliedBy = { title: t('supplied_by'), lines: ['Microns Hub DV E.E.', ...sellerContact(lang)], tinted: true, size: 8.5 };
  if (forward) at = drawInfoBox(c, at, { ...suppliedBy, width_mm: half }).cursor;
  else {
    const left = drawInfoBox(c, at, { title: t('bill_to'), lines: billTo, width_mm: half, size: 8.5 });
    const right = drawInfoBox(c, at, { ...suppliedBy, x_mm: half + 6, width_mm: half });
    at = left.cursor.y < right.cursor.y ? left.cursor : right.cursor;
  }

  // Greeting
  if (!forward) {
    at = drawParagraph(c, at, name ? t('dear', { name }) : t('dear_anon'));
    at = drawParagraph(c, at, t('intro', { date: isoDate(i.inquiry_date) }));
  }
  at = gap(c, at, 1);

  // Lines
  at = drawTable(c, at, {
    columns: widenForLabels(c.fonts.bold, [
      { label: '#', width_mm: 8 },
      { label: t('col_part'), width_mm: 28 },
      { label: t('col_description'), width_mm: forward ? 88 : 56 },
      ...(forward ? [] : [{ label: t('col_files'), width_mm: 32 }]),
      { label: t('col_qty'), width_mm: 12, align: 'right' },
      { label: t('col_unit_price'), width_mm: 22, align: 'right' },
      { label: t('col_total'), width_mm: 22, align: 'right' },
    ], 2),
    rows: i.lines.map((l) => [
      String(l.pos),
      l.product_name,
      descriptionText(l.description),
      ...(forward ? [] : [l.files.length ? l.files.join('\n') : '-']),
      String(l.qty),
      l.unit_price === null ? t('on_request') : money(l.unit_price),
      money(l.total),
    ]),
    boldColumns: forward ? [1, 4, 5] : [1, 5, 6],
  });
  for (const l of i.lines.filter((x) => x.note)) at = drawParagraph(c, at, t('note', { pos: l.pos, note: l.note }), { size: 8.5, color: COLORS.greyText });

  // Totals
  const vatRow = i.vat_mode === 'to_be_confirmed' ? { label: t('vat_greek'), value: t('vat_tbc') } : { label: t('vat_zero'), value: money(0) };
  at = drawKeyValueBox(c, at, [
    { label: t('subtotal'), value: money(i.subtotal) },
    ...(forward && i.shipping === null ? [] : [{ label: t('shipping'), value: i.shipping === null ? t('on_request') : money(i.shipping) }]),
    ...(forward ? [] : [vatRow]),
    { label: t('total_net'), value: money(i.total_net), highlight: true },
  ], { width_mm: 90, row_mm: 5.8 });
  at = drawParagraph(c, at, `${t('pricing_note_label')} ${t('pricing_note')}`, { size: 8.5, color: COLORS.greyText });
  at = gap(c, at, 1);

  // Choices
  if (i.options?.lines.length) {
    at = ensureSpace(c, at, 45 * MM); // the title stays with its first rows
    at = drawParagraph(c, at, t('options_title'), { bold: true, size: 11, color: COLORS.teal });
    at = drawTable(c, at, {
      columns: widenForLabels(c.fonts.bold, [
        { label: '#', width_mm: 8 },
        { label: t('col_part'), width_mm: 62 },
        { label: t('col_qty'), width_mm: 16, align: 'right' },
        { label: t('col_delivery'), width_mm: 26 },
        { label: t('col_working_days'), width_mm: 22, align: 'right' },
        { label: t('col_unit_price'), width_mm: 22, align: 'right' },
        { label: t('col_total'), width_mm: 24, align: 'right' },
      ], 1),
      rows: i.options.lines.flatMap((l) =>
        l.options.map((o) => [String(l.pos), l.product_name, String(o.qty), t(o.speed === 'express' ? 'speed_express' : 'speed_standard'), String(o.days), money(o.unit_price), money(o.line_total)]),
      ),
      boldColumns: [2, 5, 6],
    });
    at = drawParagraph(c, at, [t('options_note'), ...(i.options.minimum === null ? [] : [t('options_min', { amount: money(i.options.minimum) })])].join(' '), { size: 8.5, color: COLORS.greyText });
    at = gap(c, at, 1);
  }

  // Conditions
  at = drawTable(c, at, {
    columns: [
      { label: t('delivery_time'), width_mm: 45 },
      { label: t('incoterms'), width_mm: 45 },
      { label: t('payment_terms'), width_mm: 45 },
      // The day stands above: a number of days would count from the day of the first offer.
      ...(forward ? [] : [{ label: t('offer_validity'), width_mm: 45 }]),
    ],
    rows: [[conditions.delivery_time, conditions.shipping_terms, conditions.payment_terms, ...(forward ? [] : [conditions.validity_days])]],
    boldColumns: [0, 1, 2, 3],
  });

  // VAT notice
  if (!forward) at = drawInfoBox(c, at, i.vat_mode === 'to_be_confirmed'
    ? { title: t('vat_gr_title'), lines: [t('vat_gr_notice', { phone: CONTACT_PHONE })], tinted: true, size: 8.5 }
    : { title: t('vat_ic_title'), lines: [t('vat_ic_notice', { phone: CONTACT_PHONE })], tinted: true, size: 8.5 }).cursor;

  // Closing
  if (!forward) at = drawParagraph(c, at, company || name ? t('closing', { company: buyerTitle }) : t('closing_anon'));
  at = drawParagraph(c, at, t('regards'));
  at = drawParagraph(c, at, SELLER.signature, { bold: true });
  at = drawParagraph(c, at, t('signature_title', { role: t('role') }), { size: 8.5, color: COLORS.greyText });
  const notes = i.footer_notes ?? [t('footer_terms'), t('footer_net')];
  drawParagraph(c, at, [...notes, t('terms', { url: quotePdfTermsUrl(lang) })].join(' '), { size: 7, color: COLORS.greyText });

  const bytes = await saveDocument(c);
  return { bytes, pages: c.doc.getPageCount(), sha256: await sha256hex(bytes) };
}
