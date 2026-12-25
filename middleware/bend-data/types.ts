// The texts of the bend data page (roadmap WP 10.5), one file per language in ./i18n, same keys everywhere
// (workers/site/test/bend-data-page.test.ts). {version} and {date} are filled in by ./view.ts.
export type BendUiKey =
  | 'title' | 'description' | 'nav' | 'h1' | 'lead' | 'version' | 'filesTitle' | 'allMaterials' | 'chart' | 'csv' | 'json' | 'tableTitle'
  | 'howTitle' | 'solidworks' | 'inventor' | 'freecad' | 'notesTitle' | 'calculator' | 'ctaTitle' | 'ctaText';
export type BendColumn = 'material' | 'thickness' | 'tool' | 'die' | 'radius' | 'k' | 'deduction' | 'flange';

export interface BendDataText {
  ui: Record<BendUiKey, string>;
  columns: Record<BendColumn, string>;
  /** In this order: where the values come from, what the columns mean, other angles, rounding, shortest leg, the star, CSV files. */
  notes: string[];
}
