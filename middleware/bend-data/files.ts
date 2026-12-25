// The downloads of the bend data page (roadmap WP 10.5), made from the data when they are asked for: nothing generated is
// committed, so a corrected value is in every format after the next deploy. Pure and deterministic. The PDF is drawn in
// microns-ops (workers/ops/src/bend-data/pdf.ts). Files are in English: programs read them.
//
// Read on 25 December 2026:
//   SolidWorks  help.solidworks.com/2026, "Sheet Metal Gauge/Bend Table" and "Sheet Metal Gauge Tables": an Excel table per
//               material; its picture gives the cells written here (rows 1 to 5, one block per gauge from row 8). Bend type
//               "Bend Allowance" as in the picture. Thicknesses and radii ascending; radii and angles may differ per gauge.
//               Angle = "bend angle" ("Bend Table"), which "K-Factor" defines as the angle through which the material is
//               bent. The allowance is linear in the angle, so its interpolation between two rows is exact.
//               Not stated there: whether .xlsx is accepted as well as .xls. Two resellers describe .xlsx sample files of the
//               program with the same cells (links in docs/roadmap/PROGRESS.md); the page says how to save it as .xls.
//   Inventor    help.autodesk.com/cloudhelp/2026, "To Work with Bend Tables": the cells of angle column and radius row are
//               pasted from Excel into the unfold rule, one thickness at a time. No empty cells; the example has decimal points. The value
//               is x in L = A + B - x with outside legs; 0 degrees = 0 in the example, so the angle is the one bent through.
//               Up to 90 degrees only, because that help does not say how the legs are measured above. The native .txt
//               layout is described only by an example without its separators, so it is not offered.
//   FreeCAD     github.com/shaise/FreeCAD_SheetMetal, README and SheetMetalLookup.py: a CSV in the folder of material
//               definition sheets, one header line that is skipped, column 1 thickness, column 2 K-factor, linear between
//               the rows. Further columns are not read; a comment line would break it, so name, version, date and address
//               stand in the header line. One K-factor per thickness: the row marked standard.
import { CSV_NAME, JSON_NAME, programFile, PROGRAMS } from './names';
import { bendOf, byMaterial, type BendData } from './rules';
import { cellText, columnName, sheetFile, type Cell } from './xlsx';

export const SOLIDWORKS_ANGLES_DEG = [15, 30, 45, 60, 75, 90, 105, 120, 135, 150] as const;
export const INVENTOR_ANGLES_DEG = Array.from({ length: 19 }, (_, i) => i * 5);

const CSV_TYPE = 'text/csv; charset=utf-8';
const BOM = '\uFEFF';
const round = (x: number, places: number): number => Number(x.toFixed(places));

/** One line of a CSV file: comma, decimal point; a text can never be read as a formula. */
const line = (cells: ReadonlyArray<string | number>): string =>
  `${cells.map((c) => (typeof c === 'number' ? String(c) : /[",;\r\n]/.test(cellText(c)) ? `"${cellText(c).replace(/"/g, '""')}"` : cellText(c))).join(',')}\r\n`;

const stamp = (d: BendData): string[] => [d.name, `version ${d.version}`, d.date, d.page];

export const CSV_COLUMNS = ['Material', 'Thickness (mm)', 'Tool', 'Die opening (mm)', 'Inside radius (mm)', 'K-factor', 'Bend deduction 90° (mm)', 'Minimum flange (mm)', 'Standard radius'] as const;

function allCsv(d: BendData): string {
  return BOM + line(stamp(d)) + line(CSV_COLUMNS)
    + d.rules.map((r) => line([r.material, r.thickness_mm, r.tool, r.die_opening_mm ?? '', r.inside_radius_mm, r.k_factor, r.bend_deduction_mm, r.min_flange_mm, r.standard ? 'yes' : 'no'])).join('');
}

type Material = ReturnType<typeof byMaterial>[number];

function solidworks(d: BendData, m: Material): Uint8Array<ArrayBuffer> {
  const rows: Cell[][] = [
    [{ v: 'Type:', bold: true }, `${d.name} ${m.material}`],
    [{ v: 'Process', bold: true }, d.process],
    [{ v: 'Bend Type:', bold: true }, 'Bend Allowance'],
    [{ v: 'Unit:', bold: true }, 'millimeters'],
    [{ v: 'Material:', bold: true }, m.material],
    [], [],
  ];
  const merges: string[] = [];
  m.sheets.forEach((s, i) => {
    if (i > 0) rows.push([], []);
    rows.push([{ v: 'Gauge No.', bold: true }, { v: `${s.thickness_mm} mm`, bold: true }], [{ v: 'Thickness:', bold: true }, { v: s.thickness_mm, bold: true }]);
    rows.push([{ v: 'Angle', bold: true }, { v: 'Radius', bold: true }], [null, ...s.rules.map((r) => ({ v: r.inside_radius_mm, bold: true as const }))]);
    merges.push(`A${rows.length - 1}:A${rows.length}`);
    if (s.rules.length > 1) merges.push(`B${rows.length - 1}:${columnName(s.rules.length)}${rows.length - 1}`);
    for (const a of SOLIDWORKS_ANGLES_DEG) rows.push([{ v: a, bold: true }, ...s.rules.map((r) => round(bendOf(r, a)!.bend_allowance_mm, 4))]);
  });
  const about: Cell[][] = [...stamp(d).map((x): Cell[] => [x]), ['Bend allowance per bend, calculated from the K-factor of a 90° test bend.'], ['Angle: the angle through which the sheet is bent.']];
  return sheetFile({ title: `${d.name} ${m.material}`, about: stamp(d).join(', '), date: d.date, sheets: [{ name: 'Bend table', rows, merges }, { name: 'About', rows: about, merges: [] }] });
}
function inventor(d: BendData, m: Material): string {
  return BOM + line(stamp(d)) + line(['Material', m.material]) + line(['Unit', 'mm']) + m.sheets.map((s) =>
    line([]) + line(['Thickness', s.thickness_mm]) + line(['', ...s.rules.map((r) => r.inside_radius_mm)])
    + INVENTOR_ANGLES_DEG.map((a) => line([a, ...s.rules.map((r) => (a === 0 ? 0 : round(bendOf(r, a)!.bend_deduction_mm, 4)))])).join('')).join('');
}

function freecad(d: BendData, m: Material): string {
  return line(['Thickness', 'KFactor', 'Inside radius (mm)', stamp(d).join(', ')])
    + m.sheets.map((s) => s.rules.find((r) => r.standard)!).map((r) => line([r.thickness_mm, r.k_factor, r.inside_radius_mm])).join('');
}

export interface BendFile { type: string; body: string | Uint8Array<ArrayBuffer> }

/** The file of this name, or null. */
export function bendFile(d: BendData, name: string): BendFile | null {
  if (name === JSON_NAME) return { type: 'application/json; charset=utf-8', body: `${JSON.stringify(d, null, 2)}\n` };
  if (name === CSV_NAME) return { type: CSV_TYPE, body: allCsv(d) };
  for (const m of byMaterial(d)) {
    if (name === programFile('solidworks', m.slug)) return { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: solidworks(d, m) };
    if (name === programFile('inventor', m.slug)) return { type: CSV_TYPE, body: inventor(d, m) };
    if (name === programFile('freecad', m.slug)) return { type: CSV_TYPE, body: freecad(d, m) };
  }
  return null;
}

/** All names bendFile() knows, without the PDF charts. */
export const bendFileNames = (d: BendData): string[] => [JSON_NAME, CSV_NAME, ...byMaterial(d).flatMap((m) => PROGRAMS.map((p) => programFile(p, m.slug)))];
