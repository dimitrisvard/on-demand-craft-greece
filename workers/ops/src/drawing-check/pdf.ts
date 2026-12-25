// The result of a free drawing check as a PDF (roadmap WP 10.1), for the mail the visitor asked for. Drawn with the
// layout of the offer PDF (../pdf/layout.ts). It holds the cleaned result only, says that it is a first check and no
// approval, and is deterministic: the date is that of the check, so a second try of the mail has the same attachment.

import { drawingCheckText } from '../../../../middleware/drawing-check/i18n';
import { shownResult, type ShownPoint } from '../../../../middleware/drawing-check/view';
import type { Lang } from '../../../../middleware/types';
import type { CheckResult } from '../../../shared/src/business/drawing-check';
import { customerLanguage } from '../../../shared/src/mail/customer-messages.js';
import { addPage, createDocument, drawKeyValueBox, drawParagraph, gap, saveDocument, type Cursor } from '../pdf/layout';
import { footerColumns } from '../pdf/quote-pdf';

export async function renderCheckPdf(i: { language: string; date: Date; result: CheckResult }): Promise<Uint8Array> {
  const lang = customerLanguage(i.language);
  const t = drawingCheckText(lang as Lang);
  const shown = shownResult(i.result, t, lang);
  // Company, register and management; the bank account has no place on this document.
  const c = await createDocument({ title: t.ui.h1, date: i.date, footer: footerColumns(lang).slice(0, 3) });
  let at: Cursor = drawParagraph(c, addPage(c), t.ui.h1, { bold: true, size: 17 });
  at = drawParagraph(c, at, i.date.toISOString().slice(0, 10), { size: 9 });
  at = drawParagraph(c, gap(c, at, 1), t.ui.firstCheck);
  const heading = (text: string): void => {
    at = drawParagraph(c, gap(c, at, 4), text, { bold: true, size: 12 });
  };
  const withNote = (text: string, note: string | null): string => (note ? `${text} (${note})` : text);
  const list = (title: string, points: ShownPoint[], none: string): void => {
    heading(title);
    if (points.length === 0) at = drawParagraph(c, at, none);
    for (const p of points) {
      at = drawParagraph(c, gap(c, at, 1), withNote(p.label, p.note), { bold: true });
      at = drawParagraph(c, at, p.text);
    }
  };
  list(t.ui.missingTitle, shown.missing, t.ui.missingNone);
  list(t.ui.priceTitle, shown.price, t.ui.priceNone);
  if (shown.read.length > 0) {
    heading(t.ui.readTitle);
    at = drawKeyValueBox(c, gap(c, at, 1), shown.read.map((v) => ({ label: v.label, value: withNote(v.value, v.note) })), { width_mm: 180 });
  }
  return saveDocument(c);
}
