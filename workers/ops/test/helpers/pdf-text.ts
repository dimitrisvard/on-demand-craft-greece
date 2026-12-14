// Text of a PDF made by pdf-lib with embedded subset fonts (src/pdf/*), for tests: every page's content streams are
// read, each `<hex> Tj` is mapped back to Unicode through the ToUnicode CMap of the font selected by the last `Tf`,
// and each text object (BT ... ET) becomes one line. Enough for the PDFs this Worker draws (one Tj per drawText);
// not a general PDF text extractor.

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, decodePDFRawStream, type PDFObject } from 'pdf-lib';

function streamText(doc: PDFDocument, obj: PDFObject | undefined): string {
  const s = obj instanceof PDFRef ? doc.context.lookup(obj) : obj;
  if (!(s instanceof PDFRawStream)) return '';
  return new TextDecoder('latin1').decode(decodePDFRawStream(s).decode());
}

/** glyph code (hex, upper case) -> text, from a ToUnicode CMap (bfchar and bfrange). */
function parseCMap(cmap: string): Map<string, string> {
  const map = new Map<string, string>();
  const utf16 = (hex: string) => String.fromCharCode(...(hex.match(/.{4}/g) ?? []).map((h) => parseInt(h, 16)));
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(m[1].toUpperCase(), utf16(m[2]));
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const lo = parseInt(m[1], 16);
      const hi = parseInt(m[2], 16);
      const dst = parseInt(m[3], 16);
      for (let k = lo; k <= hi; k++) map.set(k.toString(16).toUpperCase().padStart(m[1].length, '0'), String.fromCharCode(dst + k - lo));
    }
  }
  return map;
}

/** One string per page; each text object is one line. Unknown glyph codes become U+FFFD. */
export async function pdfPageTexts(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPages().map((page) => {
    const fonts = new Map<string, Map<string, string>>();
    const fontDict = page.node.Resources()?.lookup(PDFName.of('Font'), PDFDict);
    for (const [name, ref] of fontDict?.entries() ?? []) {
      const font = doc.context.lookup(ref, PDFDict);
      fonts.set(name.asString(), parseCMap(streamText(doc, font.get(PDFName.of('ToUnicode')))));
    }
    const contents = page.node.Contents();
    const parts = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    const content = parts.map((p) => streamText(doc, p)).join('\n');
    const lines: string[] = [];
    let current: Map<string, string> | undefined;
    for (const bt of content.matchAll(/BT([\s\S]*?)ET/g)) {
      let line = '';
      for (const op of bt[1].matchAll(/(\/[^\s/]+)\s+[\d.]+\s+Tf|<([0-9a-fA-F]*)>\s*Tj/g)) {
        if (op[1]) current = fonts.get(op[1]);
        else if (op[2] !== undefined) {
          for (const code of op[2].match(/.{4}/g) ?? []) line += current?.get(code.toUpperCase()) ?? '�';
        }
      }
      lines.push(line);
    }
    return lines.join('\n');
  });
}

/** The whole text of a PDF (pages joined by a form feed). */
export async function pdfText(bytes: Uint8Array): Promise<string> {
  return (await pdfPageTexts(bytes)).join('\f');
}
