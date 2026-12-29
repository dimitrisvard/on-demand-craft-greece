// The flat pattern as a DXF file for the cutting program: AutoCAD 2000 (AC1015), ASCII, millimetres.
//
// Rules
//   - No file for a pattern that failed its check. There is no switch for it.
//   - Layer CUT holds only what is cut: one closed polyline per contour (arcs as bulges) and circles as CIRCLE.
//     BEND_UP and BEND_DOWN hold the bend lines, MARK and MARK_BACK the work that is not a cut, TEXT the labels.
//   - Everything lies within the box of the blank, so a program that measures all layers still gets the right size.
//   - Only plain ASCII characters: %%d is the degree sign in DXF text.
//   - The tables, blocks and objects below are the least a strict reader (AutoCAD) asks of an AC1015 file.

import type { Segment } from './contour';
import type { FlatPattern, Mark, Pt } from './types';

const LAYERS: readonly (readonly [name: string, color: number, line: string])[] = [
  ['0', 7, 'Continuous'], ['CUT', 7, 'Continuous'], ['BEND_UP', 1, 'DASHED'], ['BEND_DOWN', 5, 'DASHDOT'],
  ['MARK', 3, 'Continuous'], ['MARK_BACK', 6, 'Continuous'], ['TEXT', 8, 'Continuous'],
];

const num = (n: number): string => { const s = n.toFixed(6).replace(/\.?0+$/, ''); return s === '-0' || s === '' ? '0' : s; };
const short = (n: number): string => String(Math.round(n * 100) / 100);

/** Letters without their accents; what is left outside ASCII becomes a question mark. */
const ascii = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s/g, ' ').replace(/[^\x20-\x7e]/g, '?').replace(/%%/g, '%');

/** Corners of a closed polyline; the bulge of a corner bends the line to the next one: tan(sweep / 4). */
export function bulges(segments: readonly Segment[]): { at: Pt; bulge: number }[] {
  const out: { at: Pt; bulge: number }[] = [];
  for (const s of segments) {
    if (s.kind === 'line') out.push({ at: s.from, bulge: 0 });
    else if (s.kind === 'polyline') for (const p of s.points.slice(0, -1)) out.push({ at: p, bulge: 0 });
    else if (s.kind === 'arc') {
      // Some programs misread an arc of more than a half circle.
      const parts = Math.abs(s.sweep) > Math.PI + 1e-9 ? 2 : 1, b = Math.tan(s.sweep / parts / 4);
      out.push({ at: s.from, bulge: b });
      if (parts === 2) {
        const [x, y] = [s.from[0] - s.center[0], s.from[1] - s.center[1]], c = Math.cos(s.sweep / 2), n = Math.sin(s.sweep / 2);
        out.push({ at: [s.center[0] + c * x - n * y, s.center[1] + n * x + c * y], bulge: b });
      }
    }
  }
  return out;
}

const markText = (m: Mark): string => (m.kind === 'recess' ? `RECESS ${short(m.depth)} DEEP` : m.kind === 'bevel' ? 'BEVEL OR STEP' : `${m.kind.toUpperCase()} D${short(m.diameter ?? 0)}`);

/** The DXF text, or null when the pattern may not be cut. */
export function flatPatternDxf(p: FlatPattern): string | null {
  if (!p.check.ok) return null;
  const lines: string[] = [];
  const put = (...pairs: (string | number)[]): void => { for (let i = 0; i < pairs.length; i += 2) lines.push(String(pairs[i]), String(pairs[i + 1])); };
  let handle = 0x100;
  const next = (): string => (handle++).toString(16).toUpperCase();

  // Entities first: the header names the first free handle.
  const drawing = lines.length;
  put(0, 'SECTION', 2, 'ENTITIES');
  const entity = (kind: string, layer: string, marker: string): void => put(0, kind, 5, next(), 330, '17', 100, 'AcDbEntity', 8, layer, 100, marker);
  const contour = (segments: readonly Segment[], layer: string): void => {
    const one = segments[0];
    if (segments.length === 1 && one.kind === 'circle') {
      entity('CIRCLE', layer, 'AcDbCircle');
      put(10, num(one.center[0]), 20, num(one.center[1]), 30, 0, 40, num(one.radius));
      return;
    }
    const corners = bulges(segments);
    entity('LWPOLYLINE', layer, 'AcDbPolyline');
    put(90, corners.length, 70, 1, 43, 0);
    for (const { at, bulge } of corners) { put(10, num(at[0]), 20, num(at[1])); if (bulge !== 0) put(42, bulge.toFixed(12)); }
  };
  const size = Math.min(8, Math.max(1.5, Math.min(p.width, p.height) / 20));
  const text = (s: string, x: number, y: number, turn: number, height = size): void => {
    entity('TEXT', 'TEXT', 'AcDbText');
    put(10, num(x), 20, num(y), 30, 0, 40, num(height), 1, s, 50, num(turn), 7, 'Standard', 100, 'AcDbText');
  };
  for (const c of p.contours) contour(c.segments, 'CUT');
  for (const b of p.bends) {
    for (const [a, e] of b.lines) {
      entity('LINE', b.direction === 'up' ? 'BEND_UP' : 'BEND_DOWN', 'AcDbLine');
      put(10, num(a[0]), 20, num(a[1]), 30, 0, 11, num(e[0]), 21, num(e[1]), 31, 0);
    }
    // Along the longest stretch of the bend, beside the line, reading from below or from the right.
    const [a, e] = b.lines.reduce((x, l) => (Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]) > Math.hypot(x[1][0] - x[0][0], x[1][1] - x[0][1]) ? l : x));
    const l = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, d: Pt = [(e[0] - a[0]) / l, (e[1] - a[1]) / l];
    const label = `B${b.number} ${b.direction.toUpperCase()} ${Math.round(b.angle * 10) / 10}%%d R${short(b.innerRadius)}`;
    const h = Math.min(size, (l * 0.9) / (label.length * 0.9));
    text(label, a[0] + d[0] * l * 0.05 - d[1] * h * 0.4, a[1] + d[1] * l * 0.05 + d[0] * h * 0.4, (Math.atan2(d[1], d[0]) * 180) / Math.PI, h);
  }
  for (const m of p.marks) {
    if (m.kind === 'edge') continue; // Would only double the contour.
    contour(m.segments, m.side === 'drawn' ? 'MARK' : 'MARK_BACK');
  }
  const named = [...new Set(p.marks.filter((m) => m.kind !== 'edge').map((m) => `${markText(m)}${m.side === 'back' ? ', OTHER SIDE' : ''}`))];
  [`${ascii(p.name).trim().slice(0, 60)} T${short(p.thickness)} K${short(p.kFactor)}`.trim(), ...named.slice(0, 6)].forEach((s, i) => {
    const h = Math.min(size, (p.width * 0.9) / (s.length * 0.9));
    text(s, size * 0.5, size * (0.5 + 1.5 * i), 0, h);
  });
  put(0, 'ENDSEC');
  const entities = lines.splice(drawing);

  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$DWGCODEPAGE', 3, 'ANSI_1252', 9, '$INSBASE', 10, 0, 20, 0, 30, 0,
    9, '$EXTMIN', 10, 0, 20, 0, 30, 0, 9, '$EXTMAX', 10, num(p.width), 20, num(p.height), 30, 0, 9, '$LTSCALE', 40, num(Math.max(1, size)),
    9, '$MEASUREMENT', 70, 1, 9, '$INSUNITS', 70, 4, 9, '$LUNITS', 70, 2, 9, '$HANDSEED', 5, (handle + 16).toString(16).toUpperCase(), 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'CLASSES', 0, 'ENDSEC');

  const table = (name: string, id: string, count: number, body: () => void): void => {
    put(0, 'TABLE', 2, name, 5, id, 330, 0, 100, 'AcDbSymbolTable', 70, count);
    if (name === 'DIMSTYLE') put(100, 'AcDbDimStyleTable');
    body();
    put(0, 'ENDTAB');
  };
  const record = (kind: string, id: string, owner: string, marker: string, name: string): void => put(0, kind, kind === 'DIMSTYLE' ? 105 : 5, id, 330, owner, 100, 'AcDbSymbolTableRecord', 100, marker, 2, name);
  put(0, 'SECTION', 2, 'TABLES');
  table('VPORT', '8', 1, () => {
    record('VPORT', '23', '8', 'AcDbViewportTableRecord', '*Active');
    const middle = [num(p.width / 2), num(p.height / 2)];
    put(70, 0, 10, 0, 20, 0, 11, 1, 21, 1, 12, middle[0], 22, middle[1], 13, 0, 23, 0, 14, 10, 24, 10, 15, 10, 25, 10, 16, 0, 26, 0, 36, 1, 17, 0, 27, 0, 37, 0,
      40, num(Math.max(p.height, p.width / 1.6) * 1.1), 41, 1.6, 42, 50, 43, 0, 44, 0, 50, 0, 51, 0, 71, 0, 72, 1000, 73, 1, 74, 3, 75, 0, 76, 0, 77, 0, 78, 0);
  });
  table('LTYPE', '2', 5, () => {
    const type = (id: string, name: string, about: string, dashes: readonly number[]): void => {
      record('LTYPE', id, '2', 'AcDbLinetypeTableRecord', name);
      put(70, 0, 3, about, 72, 65, 73, dashes.length, 40, num(dashes.reduce((s, d) => s + Math.abs(d), 0)));
      for (const d of dashes) put(49, num(d), 74, 0);
    };
    type('24', 'ByBlock', '', []); type('25', 'ByLayer', '', []); type('26', 'Continuous', 'Solid line', []);
    type('27', 'DASHED', 'Dashed __ __ __', [3, -1.5]); type('28', 'DASHDOT', 'Dash dot __ . __', [4, -1, 0, -1]);
  });
  table('LAYER', '1', LAYERS.length, () => LAYERS.forEach(([name, color, line], i) => {
    record('LAYER', (0x40 + i).toString(16).toUpperCase(), '1', 'AcDbLayerTableRecord', name);
    put(70, 0, 62, color, 6, line);
  }));
  table('STYLE', '5', 1, () => { record('STYLE', '29', '5', 'AcDbTextStyleTableRecord', 'Standard'); put(70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 2.5, 3, 'txt', 4, ''); });
  table('VIEW', '7', 0, () => undefined);
  table('UCS', '6', 0, () => undefined);
  table('APPID', '3', 1, () => { record('APPID', '2A', '3', 'AcDbRegAppTableRecord', 'ACAD'); put(70, 0); });
  table('DIMSTYLE', '4', 1, () => { record('DIMSTYLE', '2B', '4', 'AcDbDimStyleTableRecord', 'Standard'); put(70, 0); });
  table('BLOCK_RECORD', '9', 2, () => {
    record('BLOCK_RECORD', '17', '9', 'AcDbBlockTableRecord', '*Model_Space'); put(340, '1A');
    record('BLOCK_RECORD', '1B', '9', 'AcDbBlockTableRecord', '*Paper_Space'); put(340, '1E');
  });
  put(0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS');
  for (const [name, owner, a, b] of [['*Model_Space', '17', '18', '19'], ['*Paper_Space', '1B', '1C', '1D']]) {
    put(0, 'BLOCK', 5, a, 330, owner, 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockBegin', 2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, 1, '');
    put(0, 'ENDBLK', 5, b, 330, owner, 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockEnd');
  }
  put(0, 'ENDSEC');
  // One by one: a call takes about a hundred thousand arguments, and a plate with 6,000 holes has more lines than that.
  for (const line of entities) lines.push(line);

  put(0, 'SECTION', 2, 'OBJECTS');
  put(0, 'DICTIONARY', 5, 'A', 330, 0, 100, 'AcDbDictionary', 281, 1, 3, 'ACAD_GROUP', 350, 'C', 3, 'ACAD_LAYOUT', 350, 'D');
  put(0, 'DICTIONARY', 5, 'C', 330, 'A', 100, 'AcDbDictionary', 281, 1);
  put(0, 'DICTIONARY', 5, 'D', 330, 'A', 100, 'AcDbDictionary', 281, 1, 3, 'Model', 350, '1A', 3, 'Layout1', 350, '1E');
  for (const [name, id, block, model, tab] of [['Model', '1A', '17', 1024, 0], ['Layout1', '1E', '1B', 0, 1]] as const) {
    put(0, 'LAYOUT', 5, id, 330, 'D', 100, 'AcDbPlotSettings', 1, '', 4, 'A3', 6, '', 40, 7.5, 41, 20, 42, 7.5, 43, 20, 44, 420, 45, 297, 46, 0, 47, 0, 48, 0, 49, 0,
      140, 0, 141, 0, 142, 1, 143, 1, 70, model, 72, 1, 73, 0, 74, 5, 7, '', 75, 16, 147, 1, 148, 0, 149, 0);
    put(100, 'AcDbLayout', 1, name, 70, 1, 71, tab, 10, 0, 20, 0, 11, 420, 21, 297, 12, 0, 22, 0, 32, 0, 14, 0, 24, 0, 34, 0, 15, num(p.width), 25, num(p.height), 35, 0,
      146, 0, 13, 0, 23, 0, 33, 0, 16, 1, 26, 0, 36, 0, 17, 0, 27, 1, 37, 0, 76, 1, 330, block);
  }
  put(0, 'ENDSEC', 0, 'EOF');
  return `${lines.join('\r\n')}\r\n`;
}
