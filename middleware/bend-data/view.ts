// View model of the bend data page (roadmap WP 10.5) for the Worker page (../renderers/bendData.ts), the React page
// (src/pages/BendDataPage.tsx) and the PDF chart (workers/ops/src/bend-data/pdf.ts), so all three show the same. Pure.
import { LANGUAGES, type Lang } from '../types';
import { withBrand } from '../titles';
import { formatNumber, type ToolLink } from '../tools/view';
import { chartName, CSV_NAME, JSON_NAME, programFile, type Program } from './names';
import { byMaterial, type BendData } from './rules';
import { BEND_DATA_FILES_PATH, bendDataPath } from './slugs';
import type { BendColumn, BendDataText } from './types';

export const BEND_COLUMNS: readonly BendColumn[] = ['material', 'thickness', 'tool', 'die', 'radius', 'k', 'deduction', 'flange'];
export const PROGRAM_NAMES: Readonly<Record<Program, string>> = { solidworks: 'SolidWorks', inventor: 'Inventor', freecad: 'FreeCAD' };

export interface FileLink { label: string; href: string }
export interface BendDataView {
  title: string;
  description: string;
  canonicalPath: string;
  alternates: Array<{ lang: string; path: string }>;
  version: string;
  files: Array<{ name: string; links: FileLink[] }>;
  headers: string[];
  rows: string[][];
  how: Array<{ name: string; text: string }>;
}

/** The entry of the page in the list of all tools. */
export const bendDataLink = (lang: Lang, t: BendDataText): ToolLink => ({ id: 'bend-data', name: t.ui.nav, lead: t.ui.lead, href: bendDataPath(lang) });

const file = (label: string, name: string): FileLink => ({ label, href: `${BEND_DATA_FILES_PATH}${name}` });

export function bendTable(lang: string, d: BendData, t: BendDataText): Pick<BendDataView, 'headers' | 'rows'> {
  const n = (x: number, places: number, trim = true): string => formatNumber(lang, x, places, { trim });
  return {
    headers: BEND_COLUMNS.map((c) => t.columns[c]),
    rows: byMaterial(d).flatMap((m) => m.sheets.flatMap((s) => s.rules.map((r) => [
      m.material, n(r.thickness_mm, 3), r.tool, r.die_opening_mm === null ? '–' : n(r.die_opening_mm, 3),
      // A star only where there is a choice.
      `${n(r.inside_radius_mm, 3)}${r.standard && s.rules.length > 1 ? ' *' : ''}`,
      n(r.k_factor, 3, false), n(r.bend_deduction_mm, 2, false), n(r.min_flange_mm, 3),
    ]))),
  };
}

export const versionLine = (d: BendData, t: BendDataText): string => t.ui.version.replace('{version}', String(d.version)).replace('{date}', d.date);

export function bendDataView(lang: Lang, d: BendData, t: BendDataText): BendDataView {
  return {
    title: withBrand(t.ui.title),
    description: t.ui.description,
    canonicalPath: bendDataPath(lang),
    alternates: [...LANGUAGES.map((l) => ({ lang: l as string, path: bendDataPath(l) })), { lang: 'x-default', path: bendDataPath('en') }],
    version: versionLine(d, t),
    files: [
      { name: t.ui.allMaterials, links: [file(t.ui.chart, chartName(lang)), file(t.ui.csv, CSV_NAME), file(t.ui.json, JSON_NAME)] },
      ...byMaterial(d).map((m) => ({
        name: m.material,
        links: (['solidworks', 'inventor', 'freecad'] as const).map((p) => file(`${PROGRAM_NAMES[p]} (${p === 'solidworks' ? 'Excel' : 'CSV'})`, programFile(p, m.slug))),
      })),
    ],
    ...bendTable(lang, d, t),
    how: (['solidworks', 'inventor', 'freecad'] as const).map((p) => ({ name: PROGRAM_NAMES[p], text: t.ui[p] })),
  };
}
