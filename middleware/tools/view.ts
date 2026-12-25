// View model of the calculator pages (roadmap WP 7.6): the Worker HTML (middleware/renderers/tools.ts) and the React
// pages (src/pages/ToolPage.tsx, ToolsIndex.tsx) print the same view, so visitors and crawlers read the same page.
// The caller passes the texts of one language: the Worker takes them from i18n/index.ts, React loads one file. This
// module must not import that registry, or every language would reach the browser.
import type { Lang } from '../types';
import { LANGUAGES } from '../types';
import { withBrand } from '../titles';
import { localizedPath } from '../slugs';
import type { ToolRate } from './rates';
import { toolPath, toolsIndexPath, type ToolId } from './slugs';
import type { ChartName, ChartNumber, ChartWords, FamilyId, InputDef, OutputDef, ToolDef, ToolsText, ToolTexts, ToolValues } from './types';

export interface Crumb { label: string; href: string }

/** A number with a fixed count of decimals, trailing zeros removed when `trim`; decimal comma except in English. */
export function formatNumber(lang: string, value: number, decimals: number, o: { signed?: boolean; trim?: boolean } = {}): string {
  // The epsilon keeps 1.005 from printing as 1.00 because of its binary form.
  let text = (Math.abs(value) + Number.EPSILON * Math.abs(value)).toFixed(decimals);
  if (o.trim && text.includes('.')) text = text.replace(/\.?0+$/, '');
  const zero = Number(text) === 0;
  const sign = zero ? '' : value < 0 ? '−' : o.signed ? '+' : '';
  return sign + localizeDecimals(lang, text);
}

/** "0.45" to "0,45" in every language but English; other text stays. */
export function localizeDecimals(lang: string, text: string): string {
  return lang === 'en' ? text : text.replace(/(\d)\.(\d)/g, '$1,$2');
}

const withUnit = (value: string, unit: string): string => (unit === '' ? value : unit === '°' ? `${value}°` : `${value} ${unit}`);

/** "Sheet thickness (mm)". A table header can also be a choice of an input (texts.words). */
export function fieldLabel(text: ToolsText, id: string, unit = ''): string {
  const label = text.labels[id] ?? text.words[id] ?? id;
  return unit ? `${label} (${unit})` : label;
}

export function choiceLabel(def: Extract<InputDef, { kind: 'choice' }>, value: string, text: ToolsText, lang: string): string {
  if (def.word && text.words[value]) return text.words[value];
  const family = def.family ? text.families[def.family(value)] ?? '' : '';
  const label = def.label ? def.label(value) : value;
  // A material number (1.4301) is a name, not a decimal.
  return [family, def.family ? label : localizeDecimals(lang, label)].filter(Boolean).join(' ');
}

/** The inputs that count for the entered values. */
export const activeInputs = (def: ToolDef, values: ToolValues): InputDef[] => def.inputs.filter((i) => !i.when || i.when(values));

/** The example the page opens with; a choice without a fixed start takes its first option. */
export function initialValues(def: ToolDef, rates: readonly ToolRate[] = []): ToolValues {
  const values: ToolValues = {};
  for (const i of def.inputs) values[i.id] = i.kind === 'choice' && i.initial === '' ? i.options(rates, values)[0] ?? '' : i.initial;
  return { ...values, ...def.example?.(rates) };
}

/** Ids of the inputs whose value is missing, not a number of the allowed kind, or out of range. */
export function invalidInputs(def: ToolDef, values: ToolValues, rates: readonly ToolRate[] = []): string[] {
  return activeInputs(def, values).filter((i) => {
    const v = values[i.id];
    if (i.kind === 'choice') return !i.options(rates, values).includes(String(v));
    if (typeof v !== 'number' || !Number.isFinite(v) || v < i.min || v > i.max || (i.integer === true && !Number.isInteger(v))) return true;
    return i.ranges !== undefined && !i.ranges(values, rates).some((r) => v > r.above && v <= r.to);
  }).map((i) => i.id);
}

/** What an input accepts, as text: "0.1 to 50 mm", or the parts that have an answer: "0.1 to 3, 5.1 to 8 mm". */
export function printRange(i: Extract<InputDef, { kind: 'number' }>, values: ToolValues, rates: readonly ToolRate[], text: ToolsText, lang: string): string {
  const one = (from: number, to: number): string => text.ui.range
    .replace('{from}', formatNumber(lang, from, 2, { trim: true })).replace('{to}', formatNumber(lang, to, 2, { trim: true }));
  const parts = (i.ranges?.(values, rates) ?? []).map((r) => {
    const to = Math.min(r.to, i.max);
    return one(Math.min(Math.max(r.above + i.step, i.min), to), to);
  });
  return withUnit(parts.length > 0 ? parts.join(', ') : one(i.min, i.max), i.unit);
}

export interface PrintedOutput { id: string; label: string; value: string; main: boolean }

/** `decimals`, or more when a small value would lose its significant digits (at most 6). */
function decimalsFor(value: number, decimals: number, digits?: number): number {
  if (!digits || value === 0) return decimals;
  return Math.min(6, Math.max(decimals, digits - 1 - Math.floor(Math.log10(Math.abs(value)))));
}

function printOutput(o: OutputDef, result: Record<string, number | string>, text: ToolsText, lang: string): string {
  if (o.word) return String(result[o.fields[0]]).split(' ').map((w) => text.words[w] ?? '').join(', ');
  if (o.text) return withUnit(String(result[o.fields[0]]), o.unit);
  const values = o.fields.map((f) => Number(result[f]));
  const small = o.small && values.every((v) => Math.abs(v) < o.small!.below) ? o.small : undefined;
  const cents = o.money === true && values[0] < 10;
  const one = (raw: number): string => {
    if (cents) return formatNumber(lang, raw === 0 ? 0 : Math.max(raw, 0.01), 2);
    const v = raw * (small?.factor ?? 1);
    return formatNumber(lang, v, decimalsFor(v, o.decimals, small?.digits ?? o.digits), { signed: o.signed, trim: true });
  };
  return (o.plusMinus ? '±' : '') + withUnit(values.length === 2 ? text.ui.range.replace('{from}', one(values[0])).replace('{to}', one(values[1])) : one(values[0]), small?.unit ?? o.unit);
}

/** The results for the entered values, or null when an input is out of range or the calculation has no answer. */
export function runTool(def: ToolDef, values: ToolValues, rates: readonly ToolRate[], text: ToolsText, lang: string): PrintedOutput[] | null {
  if (invalidInputs(def, values, rates).length > 0) return null;
  const result = def.compute(values, rates);
  if (!result) return null;
  return def.outputs.filter((o) => result[o.fields[0]] !== undefined).map((o) => ({ id: o.id, label: text.labels[o.id] ?? o.id, value: printOutput(o, result, text, lang), main: o.main === true }));
}

/** An entered value as printed: "2 mm", "Steel S235 / S355". */
export function printInput(def: ToolDef, id: string, values: ToolValues, text: ToolsText, lang: string): string {
  const i = def.inputs.find((x) => x.id === id)!;
  return i.kind === 'choice' ? choiceLabel(i, String(values[id]), text, lang) : withUnit(formatNumber(lang, Number(values[id]), 4, { trim: true }), i.unit);
}

export interface ChartView { title: string; headers: string[]; rows: string[][] }

export function toolCharts(def: ToolDef, values: ToolValues, rates: readonly ToolRate[], text: ToolsText, lang: string): ChartView[] {
  const cell = (c: string | ChartNumber | ChartWords | ChartName): string => (typeof c === 'string' ? localizeDecimals(lang, c)
    : 'name' in c ? c.name : 'words' in c ? c.words.map((w) => text.words[w] ?? text.families[w as FamilyId] ?? w).join(', ')
      : formatNumber(lang, c.value, c.decimals, { signed: c.signed, trim: c.trim }));
  return def.charts(values, rates).map((c, i) => ({
    title: text.tools[def.id].charts[i],
    headers: c.headers.map((h) => ('text' in h ? h.text : fieldLabel(text, h.label, h.unit))),
    rows: c.rows.map((r) => r.map(cell)),
  }));
}

/** id: a calculator, or 'drawing-check' (roadmap WP 10.1) or 'bend-data' (WP 10.5) in the list of all tools. */
export interface ToolLink { id: ToolId | 'drawing-check' | 'bend-data'; name: string; lead: string; href: string }

export interface ToolPageBase {
  lang: Lang;
  title: string;
  description: string;
  h1: string;
  lead: string;
  crumbs: Crumb[];
  canonicalPath: string;
  alternates: Array<{ lang: string; path: string }>;
}

/** Words of the site around the page (locale keys home and mh_nav_materials). */
export interface SiteWords { home: string; materials: string }

export interface SourceView { name: string; href?: string; internal: boolean }

export interface ToolView extends ToolPageBase {
  id: ToolId;
  texts: ToolTexts;
  text: ToolsText;
  def: ToolDef;
  values: ToolValues;
  formula: string[];
  sources: SourceView[];
  charts: ChartView[];
  others: ToolLink[];
}

export interface ToolsIndexView extends ToolPageBase {
  text: ToolsText;
  tools: ToolLink[];
}

const alternates = (pathFor: (l: Lang) => string): Array<{ lang: string; path: string }> => [
  ...LANGUAGES.map((l) => ({ lang: l as string, path: pathFor(l) })),
  { lang: 'x-default', path: pathFor('en') },
];

const links = (lang: Lang, text: ToolsText, live: readonly ToolId[]): ToolLink[] =>
  live.map((id) => ({ id, name: text.tools[id].name, lead: text.tools[id].lead, href: toolPath(lang, id) }));

/** `live`: the tools that answer 200. null when the tool is not one of them. */
export function toolView(def: ToolDef, lang: Lang, text: ToolsText, live: readonly ToolId[], rates: readonly ToolRate[], words: SiteWords): ToolView | null {
  const { id } = def;
  if (!live.includes(id)) return null;
  const t = text.tools[id];
  const values = initialValues(def, rates);
  return {
    id, lang, text, texts: t, def, values,
    title: withBrand(t.title), description: t.description, h1: t.h1, lead: t.lead,
    crumbs: [{ label: words.home, href: localizedPath(lang, 'homepage') }, { label: text.ui.nav, href: toolsIndexPath(lang) }, { label: t.name, href: toolPath(lang, id) }],
    canonicalPath: toolPath(lang, id),
    alternates: alternates((l) => toolPath(l, id)),
    formula: def.formula.map((f) => localizeDecimals(lang, f)),
    sources: def.sources.map((x) => (x.page
      ? { name: `${x.name}: ${words.materials}`, href: localizedPath(lang, 'materials-index'), internal: true }
      : { name: x.name, ...(x.url ? { href: x.url } : {}), internal: false })),
    charts: toolCharts(def, values, rates, text, lang),
    others: links(lang, text, live.filter((x) => x !== id)),
  };
}

/** null while no tool is live. */
export function toolsIndexView(lang: Lang, text: ToolsText, live: readonly ToolId[], words: SiteWords): ToolsIndexView | null {
  if (live.length === 0) return null;
  return {
    lang, text,
    title: withBrand(text.ui.indexTitle), description: text.ui.indexDescription, h1: text.ui.indexH1, lead: text.ui.indexLead,
    crumbs: [{ label: words.home, href: localizedPath(lang, 'homepage') }, { label: text.ui.nav, href: toolsIndexPath(lang) }],
    canonicalPath: toolsIndexPath(lang),
    alternates: alternates(toolsIndexPath),
    tools: links(lang, text, live),
  };
}
