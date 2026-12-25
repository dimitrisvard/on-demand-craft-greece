// File names of the downloads (roadmap WP 10.5), apart from ./files.ts so the React page does not load the generators.
export const PROGRAMS = ['solidworks', 'inventor', 'freecad'] as const;
export type Program = (typeof PROGRAMS)[number];
export const CSV_NAME = 'microns-hub-bend-data.csv';
export const JSON_NAME = 'microns-hub-bend-data.json';
export const chartName = (lang: string): string => `microns-hub-bend-chart-${lang}.pdf`;
export const programFile = (program: Program, slug: string): string => `microns-hub-${program}-${slug}.${program === 'solidworks' ? 'xlsx' : 'csv'}`;
