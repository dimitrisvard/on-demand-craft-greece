// HTML of the dashboard offer PDF (src/pages/RfqDetails.tsx generateRFQPDF renders it with html2canvas + jsPDF and
// api/emails.js action rfq-pdf mails it to the customer). Moved out of RfqDetails.tsx in rebuild step fix-pdf so that
// it can be tested.
//
// Rules
//   - The document goes to the customer, so every static text comes from the offer PDF catalogue
//     (workers/shared/src/mail/quote-pdf-messages.ts, the same one as the quote Workflow's PDF) in `lang`; the
//     dashboard screens around it stay English (owner, 14 Dec 2026).
//   - Owner decisions of 14 Dec 2026: delivery 21 working days (translated), VAT notice translated faithfully, a
//     closing in the language (no German closing on the English PDF), terms link https://www.micronshub.eu/{lang}/terms.
//   - Every value (customer data, part names, descriptions, files, notes) and every catalogue text is HTML-escaped:
//     the string is assigned to innerHTML.

import { format } from 'date-fns';
import { docOfPart } from '../../workers/shared/src/business/quality-docs';
import type { CustomerLanguage } from '../../workers/shared/src/mail/customer-messages.js';
import {
  quotePdfConditions,
  quotePdfRequestLanguage,
  quotePdfTermsUrl,
  quotePdfText,
  type QuotePdfKey,
  type QuotePdfVars,
} from '../../workers/shared/src/mail/quote-pdf-messages';

export interface OfferPdfItem {
  product_name: string;
  files: string[];
  description: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  notes: string;
}

export interface OfferPdfData {
  buyer: { name: string; company: string; address_lines: string[]; country: string };
  receipt_no: string;
  date: string;
  inquiry_date: string;
  contact_partner: { name: string; phone: string; email: string };
  items: OfferPdfItem[];
  shipping_cost: number;
  vat_rate: number;
  vat_amount: number;
  total_price: number;
  conditions: { delivery_time: string; shipping_terms: string; payment_terms: string; validity_days: string };
  footer_notes: string[];
  terms_url: string;
}

/** Text colour of the template (the container in RfqDetails.tsx uses it too). */
export const OFFER_PDF_DARK = '#2A2A2A';

/** HTML-escaped text. */
export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);
}

/** Language of the offer: the customer e-mails' resolver (stored request language, country, English). */
export function offerPdfLanguage(rfq: { parts_details?: unknown; country?: string | null } | null | undefined, customerCountry?: string | null): CustomerLanguage {
  return quotePdfRequestLanguage({ partsDetails: rfq?.parts_details, country: rfq?.country || customerCountry || undefined });
}

/** Name and description of a part in the offer. A quality document is stored in English for staff; the customer reads it in
 *  `lang`, laid out as in the quote Workflow's PDF (pdfLines in workers/ops/src/pdf/quote-pdf.ts). */
export function offerPdfItemText(lang: CustomerLanguage, item: { product_name?: string; description?: string | null; original_values?: unknown }): Pick<OfferPdfItem, 'product_name' | 'description'> {
  const doc = docOfPart(item as Record<string, unknown>);
  if (doc === null) return { product_name: item.product_name ?? '', description: item.description || '' };
  return { product_name: quotePdfText(lang, 'doc_part'), description: `${quotePdfText(lang, `doc_${doc}`)}\n${quotePdfText(lang, 'doc_scope')}` };
}

/** Conditions, footer notes and terms link of the offer in `lang` (footer notes stored on the RFQ win). */
export function offerPdfDefaults(lang: CustomerLanguage, footerNotes?: string[] | null): Pick<OfferPdfData, 'conditions' | 'footer_notes' | 'terms_url'> {
  return {
    // Owner, 14 Dec 2026: delivery stays 21 working days (translated, the number kept).
    conditions: quotePdfConditions(lang),
    footer_notes: footerNotes && footerNotes.length ? footerNotes : [quotePdfText(lang, 'footer_terms'), quotePdfText(lang, 'footer_net')],
    terms_url: quotePdfTermsUrl(lang),
  };
}

/** The offer document as HTML in `lang`. */
export function offerPdfHtml(lang: CustomerLanguage, data: OfferPdfData): string {
  /** Escaped catalogue text. */
  const t = (key: QuotePdfKey, vars: QuotePdfVars = {}) => esc(quotePdfText(lang, key, vars));
  // Brand palette (matches scripts/generate_offer_pdf.py reference)
  const TEAL = '#1FB8B8';
  const TEAL_LIGHT = '#E6F7F7';
  const DARK = OFFER_PDF_DARK;
  const GREY_TXT = '#555555';
  const GREY_LINE = '#D8D8D8';
  const GREY_BG = '#F5F7F8';

  const inquiryDate = data.inquiry_date ? new Date(data.inquiry_date) : new Date(data.date);
  const inquiryDateStr = format(inquiryDate, 'yyyy-MM-dd');
  const dateStr = format(new Date(data.date), 'yyyy-MM-dd');
  const validUntilStr = format(new Date(inquiryDate.getTime() + 14 * 24 * 60 * 60 * 1000), 'yyyy-MM-dd');
  const buyerName = (data.buyer.name || '').trim();
  const buyerCompany = (data.buyer.company || '').trim();
  const buyerAddress = data.buyer.address_lines.map((l) => l.trim()).filter((l) => l && l !== ',').map(esc).join('<br/>');
  const contactPhone = data.contact_partner.phone ? `${t('tel', { phone: data.contact_partner.phone })}<br/>` : '';
  const contactEmail = esc(data.contact_partner.email || '');
  const buyerCompanyOrName = esc(buyerCompany || buyerName || quotePdfText(lang, 'customer_anon'));
  const logoHtml = `<img src='/logo.png' style="width:200px;height:auto;display:block;" />`;

  return `
      <!-- Top accent bar -->
      <div style="height:10px;background:${TEAL};"></div>
      <div style="height:2px;background:${DARK};"></div>

      <div style="padding:24px 32px 0 32px;">
        <!-- Header: logo left, company right -->
        <div style="display:flex;justify-content:space-between;align-items:flex-start;">
          ${logoHtml}
          <div style="text-align:right;">
            <div style="font-size:15px;font-weight:bold;color:${DARK};">MICRONS HUB DV E.E.</div>
            <div style="font-size:10.5px;color:${GREY_TXT};line-height:1.5;margin-top:4px;">
              Industrial Area Street B, No. 4<br/>
              ${t('seller_city')}<br/>
              ${t('tel', { phone: '+30 697 007 7401' })}<br/>
              info@micronshub.eu &middot; www.micronshub.eu<br/>
              ${t('vat_id', { id: 'EL803129638' })}
            </div>
          </div>
        </div>

        <!-- Teal divider -->
        <div style="height:2px;background:${TEAL};margin:14px 0 18px 0;"></div>

        <!-- OFFER title + meta box -->
        <div style="display:flex;justify-content:space-between;align-items:flex-start;">
          <div>
            <div style="font-size:34px;font-weight:bold;color:${DARK};line-height:1;">${t('title')}</div>
            <div style="font-size:12px;font-weight:bold;color:${TEAL};margin-top:6px;">${t('subtitle')}</div>
          </div>
          <table style="border-collapse:collapse;background:${GREY_BG};border:1px solid ${GREY_LINE};font-size:11px;">
            <tr>
              <td style="padding:4px 12px;text-align:right;color:${GREY_TXT};font-weight:bold;font-size:9px;border-bottom:1px solid ${GREY_LINE};">${t('offer_no')}</td>
              <td style="padding:4px 12px;text-align:right;color:${DARK};font-weight:bold;border-bottom:1px solid ${GREY_LINE};">${esc(data.receipt_no || '')}</td>
            </tr>
            <tr>
              <td style="padding:4px 12px;text-align:right;color:${GREY_TXT};font-weight:bold;font-size:9px;border-bottom:1px solid ${GREY_LINE};">${t('date')}</td>
              <td style="padding:4px 12px;text-align:right;color:${DARK};font-weight:bold;border-bottom:1px solid ${GREY_LINE};">${dateStr}</td>
            </tr>
            <tr>
              <td style="padding:4px 12px;text-align:right;color:${GREY_TXT};font-weight:bold;font-size:9px;border-bottom:1px solid ${GREY_LINE};">${t('inquiry_date')}</td>
              <td style="padding:4px 12px;text-align:right;color:${DARK};font-weight:bold;border-bottom:1px solid ${GREY_LINE};">${inquiryDateStr}</td>
            </tr>
            <tr>
              <td style="padding:4px 12px;text-align:right;color:${GREY_TXT};font-weight:bold;font-size:9px;">${t('valid_until')}</td>
              <td style="padding:4px 12px;text-align:right;color:${DARK};font-weight:bold;">${validUntilStr}</td>
            </tr>
          </table>
        </div>

        <!-- Buyer + Supplier blocks -->
        <div style="display:flex;gap:14px;margin-top:18px;">
          <div style="flex:1;background:${GREY_BG};border:1px solid ${GREY_LINE};padding:12px 16px;">
            <div style="font-size:10px;font-weight:bold;color:${TEAL};margin-bottom:6px;letter-spacing:0.5px;">${t('bill_to')}</div>
            <div style="font-size:13px;font-weight:bold;color:${DARK};margin-bottom:4px;">${buyerCompanyOrName}</div>
            <div style="font-size:11px;color:${DARK};line-height:1.5;">
              ${buyerName && buyerCompany ? `${t('attn', { name: buyerName })}<br/>` : ''}
              ${buyerAddress ? `${buyerAddress}<br/>` : ''}
              ${data.buyer.country ? `${esc(data.buyer.country)}<br/>` : ''}
              ${contactPhone}
              ${contactEmail}
            </div>
          </div>
          <div style="flex:1;background:${TEAL_LIGHT};border:1px solid ${TEAL};padding:12px 16px;">
            <div style="font-size:10px;font-weight:bold;color:${TEAL};margin-bottom:6px;letter-spacing:0.5px;">${t('supplied_by')}</div>
            <div style="font-size:13px;font-weight:bold;color:${DARK};margin-bottom:4px;">Microns Hub DV E.E.</div>
            <div style="font-size:11px;color:${DARK};line-height:1.5;">
              ${t('seller_attn', { name: 'Dimitris Vardalachakis' })}<br/>
              ${t('role')}<br/>
              Industrial Area Street B, No. 4<br/>
              ${t('seller_city')}<br/>
              ${t('tel', { phone: '+30 697 007 7401' })}<br/>
              info@micronshub.eu
            </div>
          </div>
        </div>

        <!-- Intro -->
        <div style="margin-top:18px;font-size:11.5px;color:${DARK};line-height:1.5;">
          <div>${buyerName ? t('dear', { name: buyerName }) : t('dear_anon')}</div>
          <div style="margin-top:6px;">${t('intro', { date: inquiryDateStr })}</div>
        </div>

        <!-- Items table -->
        <table style="width:100%;border-collapse:collapse;margin-top:14px;font-size:11px;">
          <thead>
            <tr style="background:${DARK};color:#fff;">
              <th style="padding:8px 6px;text-align:center;font-weight:bold;width:32px;">#</th>
              <th style="padding:8px 6px;text-align:left;font-weight:bold;">${t('col_part')}</th>
              <th style="padding:8px 6px;text-align:left;font-weight:bold;">${t('col_description')}</th>
              <th style="padding:8px 6px;text-align:left;font-weight:bold;">${t('col_files')}</th>
              <th style="padding:8px 6px;text-align:center;font-weight:bold;border-left:2px solid ${TEAL};">${t('col_qty')}</th>
              <th style="padding:8px 6px;text-align:center;font-weight:bold;">${t('col_unit_price')}</th>
              <th style="padding:8px 6px;text-align:center;font-weight:bold;">${t('col_total')}</th>
            </tr>
          </thead>
          <tbody>
            ${data.items.map((item, idx) => `
              <tr style="${idx % 2 === 1 ? `background:${GREY_BG};` : 'background:#fff;'}border-bottom:1px solid ${GREY_LINE};">
                <td style="padding:6px;text-align:center;color:${DARK};">${idx + 1}</td>
                <td style="padding:6px;color:${DARK};font-weight:bold;">${esc(item.product_name || '')}</td>
                <td style="padding:6px;color:${DARK};white-space:pre-line;">${esc(item.description || '')}</td>
                <td style="padding:6px;color:${GREY_TXT};font-size:9.5px;white-space:pre-line;">${item.files && item.files.length > 0 ? item.files.map(esc).join('<br/>') : '-'}</td>
                <td style="padding:6px;text-align:center;color:${DARK};background:${TEAL_LIGHT};border-left:2px solid ${TEAL};">${item.quantity}</td>
                <td style="padding:6px;text-align:center;color:${DARK};background:${TEAL_LIGHT};font-weight:bold;">${item.unit_price.toFixed(2)}</td>
                <td style="padding:6px;text-align:center;color:${DARK};background:${TEAL_LIGHT};font-weight:bold;">${item.total_price.toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        ${data.items.filter(i => i.notes).length > 0 ? `
          <div style="margin-top:6px;font-size:10px;color:${GREY_TXT};line-height:1.4;">
            ${data.items.filter(i => i.notes).map(i => `<div>${t('note_plain', { note: i.notes })}</div>`).join('')}
          </div>
        ` : ''}

        <!-- Totals -->
        <div style="display:flex;justify-content:flex-end;margin-top:14px;">
          <table style="font-size:11px;border-collapse:collapse;min-width:280px;background:${GREY_BG};border:1px solid ${GREY_LINE};">
            <tr>
              <td style="padding:6px 14px;color:${DARK};">${t('shipping')}</td>
              <td style="padding:6px 14px;text-align:right;color:${DARK};">${data.shipping_cost.toFixed(2)}</td>
            </tr>
            <tr style="border-top:1px solid ${GREY_LINE};">
              <td style="padding:6px 14px;color:${DARK};">${t('vat_zero')}</td>
              <td style="padding:6px 14px;text-align:right;color:${DARK};">${data.vat_amount.toFixed(2)}</td>
            </tr>
            <tr style="background:${TEAL};color:#fff;font-weight:bold;font-size:12px;">
              <td style="padding:8px 14px;">${t('total')}</td>
              <td style="padding:8px 14px;text-align:right;">${data.total_price.toFixed(2)}</td>
            </tr>
          </table>
        </div>
        <div style="clear:both;"></div>

        <div style="margin-top:10px;font-size:10px;color:${GREY_TXT};line-height:1.5;">
          <b>${t('pricing_note_label')}</b> ${t('pricing_note')}
        </div>

        <!-- Conditions strip -->
        <table style="width:100%;border-collapse:collapse;margin-top:14px;background:${GREY_BG};border:1px solid ${GREY_LINE};">
          <tr>
            <td style="padding:8px 14px;border-right:1px solid ${GREY_LINE};width:25%;">
              <div style="font-size:9px;font-weight:bold;color:${TEAL};letter-spacing:0.5px;">${t('delivery_time')}</div>
              <div style="font-size:12px;font-weight:bold;color:${DARK};margin-top:2px;">${esc(data.conditions.delivery_time)}</div>
            </td>
            <td style="padding:8px 14px;border-right:1px solid ${GREY_LINE};width:25%;">
              <div style="font-size:9px;font-weight:bold;color:${TEAL};letter-spacing:0.5px;">${t('incoterms')}</div>
              <div style="font-size:12px;font-weight:bold;color:${DARK};margin-top:2px;">${data.conditions.shipping_terms}</div>
            </td>
            <td style="padding:8px 14px;border-right:1px solid ${GREY_LINE};width:25%;">
              <div style="font-size:9px;font-weight:bold;color:${TEAL};letter-spacing:0.5px;">${t('payment_terms')}</div>
              <div style="font-size:12px;font-weight:bold;color:${DARK};margin-top:2px;">${esc(data.conditions.payment_terms)}</div>
            </td>
            <td style="padding:8px 14px;width:25%;">
              <div style="font-size:9px;font-weight:bold;color:${TEAL};letter-spacing:0.5px;">${t('offer_validity')}</div>
              <div style="font-size:12px;font-weight:bold;color:${DARK};margin-top:2px;">${esc(data.conditions.validity_days)}</div>
            </td>
          </tr>
        </table>

        <!-- Intra-community supply notice -->
        <div style="margin-top:14px;background:${TEAL_LIGHT};border:1px solid ${TEAL};padding:10px 14px;font-size:10.5px;color:${GREY_TXT};line-height:1.5;">
          <b>${t('vat_ic_title')}:</b> ${t('vat_ic_notice', { phone: '+30 697 007 7401' })}
        </div>

        <!-- Closing -->
        <div style="margin-top:18px;font-size:11px;color:${DARK};line-height:1.5;">
          ${buyerCompany || buyerName ? t('closing', { company: buyerCompany || buyerName }) : t('closing_anon')}
        </div>
        <div style="margin-top:10px;font-size:11px;color:${DARK};">${t('regards')}</div>
        <div style="margin-top:2px;font-size:12px;font-weight:bold;color:${DARK};">Dimitris Vardalachakis</div>
        <div style="font-size:10px;color:${GREY_TXT};">${t('signature_title', { role: quotePdfText(lang, 'role') })}</div>
        <div style="margin-top:10px;font-size:8.5px;color:${GREY_TXT};line-height:1.4;">
          ${[...data.footer_notes.map((n: string) => esc(n)), t('terms', { url: data.terms_url })].join(' ')}
        </div>

        <div style="height:20px;"></div>
      </div>

      <!-- Footer band -->
      <div style="height:2px;background:${TEAL};"></div>
      <div style="background:${DARK};color:#fff;padding:14px 32px;font-size:9px;line-height:1.5;">
        <table style="width:100%;border-collapse:collapse;">
          <tr style="vertical-align:top;">
            <td style="width:25%;padding-right:10px;">
              <div style="font-size:8px;font-weight:bold;color:${TEAL};margin-bottom:4px;letter-spacing:0.5px;">${t('f_company')}</div>
              <div>MICRONS HUB DV E.E.</div>
              <div>Industrial Area Street B No. 4</div>
              <div>${t('footer_city')}</div>
            </td>
            <td style="width:25%;padding-right:10px;">
              <div style="font-size:8px;font-weight:bold;color:${TEAL};margin-bottom:4px;letter-spacing:0.5px;">${t('f_register')}</div>
              <div>${t('country')}</div>
              <div>${t('vat_id', { id: 'EL803129638' })}</div>
              <div>GEMI: 169893827000</div>
            </td>
            <td style="width:25%;padding-right:10px;">
              <div style="font-size:8px;font-weight:bold;color:${TEAL};margin-bottom:4px;letter-spacing:0.5px;">${t('f_management')}</div>
              <div>Dimitris Vardalachakis</div>
              <div>${t('role')}</div>
              <div>info@micronshub.eu</div>
            </td>
            <td style="width:25%;">
              <div style="font-size:8px;font-weight:bold;color:${TEAL};margin-bottom:4px;letter-spacing:0.5px;">${t('f_bank')}</div>
              <div>National Bank of Greece</div>
              <div>GR49 0110 2040 0000 2040 0891 170</div>
              <div>SWIFT/BIC: ETHNGRAA</div>
            </td>
          </tr>
        </table>
      </div>
  `;
}
