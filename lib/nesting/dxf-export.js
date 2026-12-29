/**
 * The cutting file of one sheet: AutoCAD 2000 (AC1015), ASCII, millimetres, like the DXF of a single flat pattern
 * (workers/shared/src/unfold/dxf.ts).
 *
 *   - Every contour as it was drawn: circles as CIRCLE, arcs as ARC, straight edges as LINE, six decimals.
 *   - The parts lie where the preview shows them (placeOf in geometry.js is used for both).
 *   - Layer SHEET_BOUNDARY holds the edge of the sheet, a layer PART_<name> the contours of each part. Bend lines are not
 *     written: a cutting program could cut them.
 */
import { line, moved } from './contour.js';
import { placeOf } from './geometry.js';

const num = (n, decimals = 6) => { const s = n.toFixed(decimals).replace(/\.?0+$/, ''); return s === '-0' || s === '' ? '0' : s; };
const degrees = (rad) => { const d = ((rad * 180) / Math.PI) % 360; return num(d < 0 ? d + 360 : d, 10); };

/** Letters without their accents; a layer name takes no other signs than these. Two parts never share a layer. */
function layerNames() {
  const taken = new Set(['0', 'SHEET_BOUNDARY']);
  return (name) => {
    const plain = `PART_${name}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ()$._-]/g, '_').trim().slice(0, 200);
    let layer = plain;
    for (let n = 2; taken.has(layer.toUpperCase()); n++) layer = `${plain}_${n}`;
    taken.add(layer.toUpperCase());
    return layer;
  };
}

/**
 * @param {{ placements: Array }} sheet
 * @param {{ w: number, h: number }} sheetSize in mm
 * @param {Array} partsLookup parts with partId, name, outer and shape (dxf-import.js). Without a shape the polygons are written.
 * @returns {string} the DXF, base64
 */
export function generateNestedDxf(sheet, sheetSize, partsLookup) {
  const layerOf = layerNames(), layers = new Map(), entities = [];
  let handle = 0x100;
  const out = (list, ...pairs) => { for (const x of pairs) list.push(String(x)); };
  const entity = (kind, layer, marker, ...pairs) => out(entities, 0, kind, 5, (handle++).toString(16).toUpperCase(), 330, '17', 100, 'AcDbEntity', 8, layer, 100, marker, ...pairs);
  const draw = (segments, layer) => {
    for (const s of segments) {
      if (s.kind === 'line') entity('LINE', layer, 'AcDbLine', 10, num(s.a.x), 20, num(s.a.y), 30, 0, 11, num(s.b.x), 21, num(s.b.y), 31, 0);
      else {
        entity(s.kind === 'arc' ? 'ARC' : 'CIRCLE', layer, 'AcDbCircle', 10, num(s.c.x), 20, num(s.c.y), 30, 0, 40, num(s.r));
        // An arc of a DXF runs counter-clockwise.
        if (s.kind === 'arc') out(entities, 100, 'AcDbArc', 50, degrees(Math.min(s.from, s.from + s.sweep)), 51, degrees(Math.max(s.from, s.from + s.sweep)));
      }
    }
  };
  const ofPolygon = (points) => points.map((p, i) => line(p, points[(i + 1) % points.length]));

  const { w, h } = sheetSize;
  draw(ofPolygon([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]), 'SHEET_BOUNDARY');
  for (const placement of sheet.placements || []) {
    const part = partsLookup.find((p) => p.partId === placement.partId || p.name === placement.partId);
    if (!part?.outer || part.outer.length < 3) continue;
    if (!layers.has(part)) layers.set(part, layerOf(part.name || placement.partId));
    const place = placeOf(part.outer, placement), shape = part.shape ?? { outer: ofPolygon(part.outer), holes: (part.holes || []).map(ofPolygon) };
    for (const contour of [shape.outer, ...shape.holes]) draw(moved(contour, place), layers.get(part));
  }
  return Buffer.from(document(entities, ['0', 'SHEET_BOUNDARY', ...layers.values()], w, h, handle)).toString('base64');
}

/** The frame around the entities: the least a strict reader (AutoCAD) asks of an AC1015 file. */
function document(entities, layers, w, h, handle) {
  const text = [];
  const put = (...pairs) => { for (const x of pairs) text.push(String(x)); };
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$DWGCODEPAGE', 3, 'ANSI_1252', 9, '$INSBASE', 10, 0, 20, 0, 30, 0,
    9, '$EXTMIN', 10, 0, 20, 0, 30, 0, 9, '$EXTMAX', 10, num(w), 20, num(h), 30, 0, 9, '$MEASUREMENT', 70, 1, 9, '$INSUNITS', 70, 4, 9, '$LUNITS', 70, 2,
    9, '$HANDSEED', 5, (handle + layers.length + 16).toString(16).toUpperCase(), 0, 'ENDSEC', 0, 'SECTION', 2, 'CLASSES', 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES');
  const table = (name, id, records) => {
    put(0, 'TABLE', 2, name, 5, id, 330, 0, 100, 'AcDbSymbolTable', 70, records.length);
    if (name === 'DIMSTYLE') put(100, 'AcDbDimStyleTable');
    for (const [own, marker, label, ...rest] of records) put(0, name, name === 'DIMSTYLE' ? 105 : 5, own, 330, id, 100, 'AcDbSymbolTableRecord', 100, marker, 2, label, ...rest);
    put(0, 'ENDTAB');
  };
  table('VPORT', '8', [['23', 'AcDbViewportTableRecord', '*Active', 70, 0, 10, 0, 20, 0, 11, 1, 21, 1, 12, num(w / 2), 22, num(h / 2), 13, 0, 23, 0, 14, 10, 24, 10, 15, 10, 25, 10, 16, 0, 26, 0, 36, 1, 17, 0, 27, 0, 37, 0,
    40, num(Math.max(h, w / 1.6) * 1.1), 41, 1.6, 42, 50, 43, 0, 44, 0, 50, 0, 51, 0, 71, 0, 72, 1000, 73, 1, 74, 3, 75, 0, 76, 0, 77, 0, 78, 0]]);
  table('LTYPE', '2', [['24', 'ByBlock', ''], ['25', 'ByLayer', ''], ['26', 'Continuous', 'Solid line']].map(([id, name, about]) => [id, 'AcDbLinetypeTableRecord', name, 70, 0, 3, about, 72, 65, 73, 0, 40, 0]));
  table('LAYER', '1', layers.map((name, i) => [(handle + i).toString(16).toUpperCase(), 'AcDbLayerTableRecord', name, 70, 0, 62, name === 'SHEET_BOUNDARY' ? 8 : 7, 6, 'Continuous']));
  table('STYLE', '5', [['29', 'AcDbTextStyleTableRecord', 'Standard', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 2.5, 3, 'txt', 4, '']]);
  table('VIEW', '7', []);
  table('UCS', '6', []);
  table('APPID', '3', [['2A', 'AcDbRegAppTableRecord', 'ACAD', 70, 0]]);
  table('DIMSTYLE', '4', [['2B', 'AcDbDimStyleTableRecord', 'Standard', 70, 0]]);
  table('BLOCK_RECORD', '9', [['17', 'AcDbBlockTableRecord', '*Model_Space', 340, '1A'], ['1B', 'AcDbBlockTableRecord', '*Paper_Space', 340, '1E']]);
  put(0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS');
  for (const [name, owner, a, b] of [['*Model_Space', '17', '18', '19'], ['*Paper_Space', '1B', '1C', '1D']]) {
    put(0, 'BLOCK', 5, a, 330, owner, 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockBegin', 2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, 1, '');
    put(0, 'ENDBLK', 5, b, 330, owner, 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockEnd');
  }
  put(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  // Joined on its own: a call takes about a hundred thousand arguments, and a full sheet has more lines than that.
  const head = text.splice(0);
  put(0, 'ENDSEC', 0, 'SECTION', 2, 'OBJECTS');
  put(0, 'DICTIONARY', 5, 'A', 330, 0, 100, 'AcDbDictionary', 281, 1, 3, 'ACAD_GROUP', 350, 'C', 3, 'ACAD_LAYOUT', 350, 'D');
  put(0, 'DICTIONARY', 5, 'C', 330, 'A', 100, 'AcDbDictionary', 281, 1);
  put(0, 'DICTIONARY', 5, 'D', 330, 'A', 100, 'AcDbDictionary', 281, 1, 3, 'Model', 350, '1A', 3, 'Layout1', 350, '1E');
  for (const [name, id, block, model, tab] of [['Model', '1A', '17', 1024, 0], ['Layout1', '1E', '1B', 0, 1]]) {
    put(0, 'LAYOUT', 5, id, 330, 'D', 100, 'AcDbPlotSettings', 1, '', 4, 'A3', 6, '', 40, 7.5, 41, 20, 42, 7.5, 43, 20, 44, 420, 45, 297, 46, 0, 47, 0, 48, 0, 49, 0,
      140, 0, 141, 0, 142, 1, 143, 1, 70, model, 72, 1, 73, 0, 74, 5, 7, '', 75, 16, 147, 1, 148, 0, 149, 0);
    put(100, 'AcDbLayout', 1, name, 70, 1, 71, tab, 10, 0, 20, 0, 11, 420, 21, 297, 12, 0, 22, 0, 32, 0, 14, 0, 24, 0, 34, 0, 15, num(w), 25, num(h), 35, 0,
      146, 0, 13, 0, 23, 0, 33, 0, 16, 1, 26, 0, 36, 0, 17, 0, 27, 1, 37, 0, 76, 1, 330, block);
  }
  put(0, 'ENDSEC', 0, 'EOF');
  return `${[head.join('\r\n'), entities.join('\r\n'), text.join('\r\n')].join('\r\n')}\r\n`;
}
