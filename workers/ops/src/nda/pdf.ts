// The PDF copy of an accepted non-disclosure agreement (roadmap WP 2.5): both parties, when and how it was accepted,
// the exact version and its full text. Drawn with the layout of the offer PDF (pdf/layout.ts).
//
// Rules
//   - The text is the stored row the visitor accepted (nda_texts), never the one in force today.
//   - Name, company and address of the visitor are drawn as plain text; they were cleaned before (business/nda.ts).
//     The PDF says that the address was typed in and not checked.
//   - Deterministic: the date is the time of acceptance, so the same acceptance gives the same bytes.

import { ndaParagraphs } from '../../../shared/src/business/nda';
import { customerLanguage, customerText, type CustomerKey } from '../../../shared/src/mail/customer-messages.js';
import { sha256hex } from '../agents/ids';
import { addPage, contentBox, createDocument, drawInfoBox, drawParagraph, gap, MM, saveDocument, SELLER } from '../pdf/layout';
import { footerColumns, type RenderedPdf } from '../pdf/quote-pdf';

export interface NdaPdfInput {
  id: string;
  text_version: string;
  language: string;
  title: string;
  body: string;
  accept_label: string;
  name: string;
  company: string;
  email: string;
  accepted_at: Date;
}

/** '2026-12-24 10:00 UTC'. */
export function utcMinute(d: Date): string {
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export async function renderNdaPdf(i: NdaPdfInput): Promise<RenderedPdf> {
  const lang = customerLanguage(i.language);
  const t = (key: CustomerKey<'nda_pdf'>, vars?: Record<string, string>) => customerText(lang, 'nda_pdf', key, vars);
  // Company, register and management; the bank account has no place on this document.
  const c = await createDocument({ title: `${i.title} (${i.text_version})`, date: i.accepted_at, footer: footerColumns(lang).slice(0, 3) });
  let at = drawParagraph(c, addPage(c), i.title, { bold: true, size: 17 });
  at = drawParagraph(c, at, `${t('version')}: ${i.text_version}`, { size: 9 });
  at = gap(c, at, 2);

  const half = (contentBox().width / MM - 6) / 2;
  const ours = drawInfoBox(c, at, { title: t('party1'), lines: [SELLER.name, ...SELLER.lines, SELLER.signature], width_mm: half, tinted: true, size: 8.5 });
  const theirs = drawInfoBox(c, at, { title: t('party2'), lines: [i.company, i.name, `${i.email} (${t('unverified')})`], x_mm: half + 6, width_mm: half, size: 8.5 });
  at = ours.cursor.y < theirs.cursor.y ? ours.cursor : theirs.cursor;

  at = drawInfoBox(c, at, { title: t('accepted'), lines: [utcMinute(i.accepted_at), t('how'), `“${i.accept_label}”`, `${t('reference')}: ${i.id}`], size: 8.5 }).cursor;
  at = gap(c, at, 2);
  for (const p of ndaParagraphs(i.body)) at = drawParagraph(c, at, p.text, p.heading ? { bold: true, size: 10.5 } : undefined);

  const bytes = await saveDocument(c);
  return { bytes, pages: c.doc.getPageCount(), sha256: await sha256hex(bytes) };
}
