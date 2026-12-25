// The printable bend chart (roadmap WP 10.5), drawn with the layout of the offer PDF (../pdf/layout.ts): the table, the
// notes, version, date and the address of the page, in the language of the page. Deterministic: its date is that of the data.

import { bendDataText } from '../../../../middleware/bend-data/i18n';
import type { BendData } from '../../../../middleware/bend-data/rules';
import { bendDataPath } from '../../../../middleware/bend-data/slugs';
import { bendTable, versionLine } from '../../../../middleware/bend-data/view';
import { SITE_BASE, type Lang } from '../../../../middleware/types';
import { addPage, CELL_PAD, contentBox, createDocument, drawParagraph, drawTable, gap, MM, saveDocument, TABLE_SIZE, textWidth, type Cursor, type DocContext } from '../pdf/layout';
import { footerColumns } from '../pdf/quote-pdf';

const NAMES = [0, 2]; // material and tool; the other columns hold numbers

/** Every number column is as wide as its longest word or value, so none is broken in any language; the names share the rest. */
export function chartWidths(c: DocContext, headers: string[], rows: string[][]): number[] {
  const wide = (text: string): number => Math.max(...text.split(' ').map((w) => textWidth(c.fonts.bold, w, TABLE_SIZE)));
  const widths = headers.map((h, i) => (NAMES.includes(i) ? 0 : Math.max(wide(h), ...rows.map((r) => wide(r[i]))) + 2 * CELL_PAD + 0.5));
  const rest = Math.max(40 * MM, contentBox().width - widths.reduce((a, b) => a + b, 0));
  return widths.map((w, i) => (NAMES.includes(i) ? rest / NAMES.length : w) / MM);
}

export async function renderBendChart(lang: Lang, data: BendData): Promise<Uint8Array> {
  const t = bendDataText(lang);
  const { headers, rows } = bendTable(lang, data, t);
  // Company, register and management; the bank account has no place on this document.
  const c = await createDocument({ title: `${data.name} v${data.version}`, date: new Date(`${data.date}T00:00:00Z`), footer: footerColumns(lang).slice(0, 3) });
  let at: Cursor = drawParagraph(c, addPage(c), t.ui.h1, { bold: true, size: 17 });
  at = drawParagraph(c, at, `${data.name} · ${versionLine(data, t)} · ${SITE_BASE}${bendDataPath(lang)}`, { size: 9 });
  const widths = chartWidths(c, headers, rows);
  at = drawTable(c, gap(c, at, 2), {
    columns: headers.map((label, i) => ({ label, width_mm: widths[i], ...(NAMES.includes(i) ? {} : { align: 'right' as const }) })),
    rows,
    boldColumns: [0],
  });
  at = drawParagraph(c, gap(c, at, 3), t.ui.notesTitle, { bold: true, size: 12 });
  // All notes but the last, which is about the CSV files.
  for (const note of t.notes.slice(0, -1)) at = drawParagraph(c, gap(c, at, 1), note);
  return saveDocument(c);
}
