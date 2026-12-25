// A small Excel file (Office Open XML, ECMA-376) without a library, for the SolidWorks tables of ./files.ts: numbers and
// texts, bold or not, merged cells, several sheets. Every text is written as an inline string, which Excel never evaluates,
// so no cell can be a formula. The parts are stored uncompressed in the ZIP container; the same input gives the same bytes.
// Pure.

export type Cell = string | number | { v: string | number; bold?: true } | null;
export interface Workbook {
  title: string;
  about: string;
  /** YYYY-MM-DD */
  date: string;
  sheets: ReadonlyArray<{ name: string; rows: readonly Cell[][]; merges: readonly string[] }>;
}

/** A text for a spreadsheet cell: one that starts like a formula gets an apostrophe in front; no control characters. */
export const cellText = (text: string): string => {
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/[\u0000-\u001f\u007f]/g, ' ');
  return /^\s*[=+\-@]/.test(clean) ? `'${clean}` : clean;
};

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function sheetXml(s: Workbook['sheets'][number]): string {
  const rows = s.rows.map((row, r) => {
    const cells = row.map((cell, c) => {
      if (cell === null) return '';
      const { v, bold } = typeof cell === 'object' ? cell : { v: cell, bold: undefined };
      const at = `r="${columnName(c)}${r + 1}"${bold ? ' s="1"' : ''}`;
      return typeof v === 'number' ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xml(cellText(v))}</t></is></c>`;
    }).join('');
    return cells ? `<row r="${r + 1}">${cells}</row>` : '';
  }).join('');
  const merges = s.merges.length ? `<mergeCells count="${s.merges.length}">${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  return `${HEAD}<worksheet xmlns="${MAIN}"><cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="2" width="28" customWidth="1"/></cols><sheetData>${rows}</sheetData>${merges}</worksheet>`;
}

export function sheetFile(w: Workbook): Uint8Array<ArrayBuffer> {
  const ids = w.sheets.map((_, i) => i + 1);
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const font = (bold: string): string => `<font>${bold}<sz val="11"/><name val="Calibri"/></font>`;
  const parts: Array<[string, string]> = [
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${ids.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(w.title)}</dc:title><dc:creator>Microns Hub</dc:creator><dc:description>${xml(w.about)}</dc:description><dcterms:created xsi:type="dcterms:W3CDTF">${w.date}T00:00:00Z</dcterms:created></cp:coreProperties>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${w.sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${ids.map((i) => `<Relationship Id="rId${i}" Type="${REL}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId${ids.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2">${font('')}${font('<b/>')}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...w.sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zipStored(parts, w.date);
}

// ---- ZIP container, method "stored" ----

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipStored(parts: ReadonlyArray<[string, string]>, date: string): Uint8Array<ArrayBuffer> {
  const [y, m, d] = date.split('-').map(Number);
  const day = ((y - 1980) << 9) | (m << 5) | d;
  const encode = new TextEncoder();
  const u16 = (...xs: number[]): number[] => xs.flatMap((x) => [x & 0xff, (x >>> 8) & 0xff]);
  const u32 = (x: number): number[] => u16(x & 0xffff, x >>> 16);
  const chunks: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [path, text] of parts) {
    const name = encode.encode(path);
    const body = encode.encode(text);
    // version 2.0, UTF-8 names, stored, time 0, date, checksum, both sizes, length of the name, no extra field
    const shared = [...u16(20, 0x0800, 0, 0, day), ...u32(crc32(body)), ...u32(body.length), ...u32(body.length), ...u16(name.length, 0)];
    const local = Uint8Array.from([...u32(0x04034b50), ...shared]);
    directory.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...shared, ...u16(0, 0, 0), ...u32(0), ...u32(offset)]), name);
    chunks.push(local, name, body);
    offset += local.length + name.length + body.length;
  }
  const size = directory.reduce((n, x) => n + x.length, 0);
  const all = [...chunks, ...directory, Uint8Array.from([...u32(0x06054b50), ...u16(0, 0, parts.length, parts.length), ...u32(size), ...u32(offset), ...u16(0)])];
  const out = new Uint8Array(all.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of all) {
    out.set(x, at);
    at += x.length;
  }
  return out;
}
