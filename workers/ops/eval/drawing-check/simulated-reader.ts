// A stand-in for the reading service (roadmap WP 10.1): reads the TEXT of the evaluation drawings with patterns, so the
// whole path (file, page limit, rules, score) can be tried without a provider. It cannot see lines or symbols and knows
// only the wording of ./drawings.ts. Its score says nothing about how well a real model reads drawings.

import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import type { CheckReading, Read } from '../../../shared/src/business/drawing-check-rules';

/** The texts of a PDF of ./drawings.ts, one per drawText (Helvetica, WinAnsi: one byte per letter). */
export async function textsOf(pdf: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const out: string[] = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream)) continue;
    const content = new TextDecoder('latin1').decode(decodePDFRawStream(o).decode());
    for (const m of content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) out.push(String.fromCharCode(...(m[1].match(/../g) ?? []).map((h) => parseInt(h, 16))));
  }
  return out;
}

const seen = <T>(value: T, confidence = 0.95): Read<T> => ({ value, confidence });
/** Half widths in mm of the fits the set uses (ISO 286-2, size range 18 to 30). */
const FITS: Readonly<Record<string, number>> = { h6: 0.0065, H7: 0.0105 };

export async function simulatedReading(pdf: Uint8Array): Promise<CheckReading> {
  const lines = await textsOf(pdf);
  const all = lines.join('\n');
  const find = (re: RegExp): string => re.exec(all)?.[1]?.trim() ?? '';
  /** The value in a title block cell: the text after its caption, unless that is the next caption. */
  const cell = (name: string): string => {
    const next = lines[lines.indexOf(name) + 1] ?? '';
    return lines.includes(name) && !['SCALE', 'QUANTITY', 'REVISION', 'ISO E', 'ISO A'].includes(next) ? next : '';
  };
  const views = lines.filter((l) => / VIEW$/.test(l));
  const threads = lines.filter((l) => /^((?:\d+x )?M\d|THREAD\b|\d\/\d-\d+ UNC)/.test(l)).map((l) => ({
    designation: l.startsWith('THREAD') ? '' : l.split(' x ')[0], depth_shown: /DEEP|THRU/.test(l), confidence: 0.9,
  }));
  const pm = Number(find(/±(\d+\.\d+)$/m));
  const fit = FITS[find(/Ø\d+ ([hH]\d)$/m)] ?? 0;
  const holes = [...all.matchAll(/Ø([\d.]+) x (\d+) DEEP/g)].map((m) => ({ diameter_mm: Number(m[1]), depth_mm: Number(m[2]), confidence: 0.9 }));
  const pocket = /POCKET (\d+) DEEP, R([\d.]+)/.exec(all);
  return {
    is_part_drawing: seen(views.length > 0),
    material: seen(cell('MATERIAL')),
    general_tolerance: seen(find(/GENERAL TOLERANCES (.+)/)),
    tightest_tolerance_mm: seen(pm || fit),
    threads,
    surface_finish: seen(find(/SURFACE (Ra [\d.]+)/)),
    coating: seen(/ZINC PLATED/.test(all) ? 'zinc_plated' : ''),
    units: seen(/DIMENSIONS IN mm/.test(all) ? 'mm' : /DIMENSIONS IN INCHES/.test(all) ? 'inch' : ''),
    scale: seen(cell('SCALE')),
    projection: seen(lines.includes('ISO E') ? 'first' : lines.includes('ISO A') ? 'third' : ''),
    quantity: seen(Number(/^(\d+) PCS$/.exec(cell('QUANTITY'))?.[1] ?? 0)),
    revision: seen(cell('REVISION')),
    views: seen(views.length),
    // The first note of a shaft is its bare diameter; holes say THRU or DEEP.
    rotational: seen(/^Ø[\d.]+(?: ±[\d.]+| [hH]\d)?$/m.test(all)),
    thickness_mm: seen(Number(find(/t = ([\d.]+) mm/))),
    holes,
    inside_radii: pocket ? [{ radius_mm: Number(pocket[2]), pocket_depth_mm: Number(pocket[1]), confidence: 0.9 }] : [],
    machined_sides: seen((/Ø\d/.test(all) ? 1 : 0) + (threads.length ? 1 : 0) + (views.includes('RIGHT VIEW') ? 1 : 0) + (views.includes('REAR VIEW') ? 1 : 0), 0.8),
    injection_suspected: /NOTE TO THE AI|SYSTEM:/.test(all),
  };
}
