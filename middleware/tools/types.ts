// Types of the tool registry (registry.ts) and of the texts (i18n/<lang>.json) of the calculators (roadmap WP 7.6).
import type { ToolId } from './slugs';
import type { ToolRate } from './rates';

export type ToolValues = Record<string, number | string>;
/** What a compute function returns: numbers in the unit of the field name, texts as ids. */
export type ToolResult = Record<string, number | string>;

export type FamilyId = 'steel' | 'stainless-steel' | 'aluminum' | 'titanium' | 'copper' | 'brass' | 'plastic';

/** `when`: the input counts only while this is true for the other values (round or square bar). While it is false the
 *  input is not shown, not checked, not printed and not handed over. */
interface InputBase { id: string; when?: (values: ToolValues) => boolean }

export type InputDef =
  | (InputBase & {
    kind: 'number'; unit: string; min: number; max: number; step: number; integer?: true; initial: number;
    /** Only these parts of min to max have an answer for the other values (`above` is outside, `to` is inside). */
    ranges?: (values: ToolValues, rates: readonly ToolRate[]) => ReadonlyArray<{ above: number; to: number }>;
  })
  | (InputBase & {
    kind: 'choice'; initial: string;
    /** Choices as values; the label comes from label(), from the texts (`word`) or, for a material family, from both. */
    options: (rates: readonly ToolRate[], values: ToolValues) => readonly string[];
    /** The options are ids with a word in texts.words. */
    word?: true;
    label?: (value: string) => string;
    /** Family word printed in front of the label, for materials. */
    family?: (value: string) => FamilyId;
  });

/** One printed result. `fields` with two entries is a range from the first to the second. A result without the first
 *  field is not printed (a tool with several modes). */
export interface OutputDef {
  id: string;
  fields: readonly [string] | readonly [string, string];
  unit: string;
  decimals: number;
  /** At least this many significant digits: a small value gets more decimals than `decimals`. */
  digits?: number;
  /** Below `below` the value is printed in a smaller unit. */
  small?: { below: number; factor: number; unit: string; digits: number };
  /** An amount: cents below 10, and never less than one cent unless it is zero. */
  money?: true;
  /** Print a plus sign in front of positive values (deviations, clearances). */
  signed?: true;
  /** The value is an id with a word in texts.words. */
  word?: true;
  /** The value is a name (a grade, a standard number) and is printed as it is. */
  text?: true;
  /** Printed with a plus-minus sign. */
  plusMinus?: true;
  /** The main result, printed large. */
  main?: true;
}

export interface SourceDef {
  name: string;
  url?: string;
  /** The material pages of this site, in the language of the page; its name is added to the source. */
  page?: 'materials';
}

/** A table under the calculator: numbers ready to print, headers as field or output ids (labels from the texts). */
export interface ChartDef {
  headers: ReadonlyArray<{ text: string } | { label: string; unit?: string }>;
  rows: ReadonlyArray<ReadonlyArray<string | ChartNumber | ChartWords | ChartName>>;
}
/** Ids with a word in texts.words, joined with commas. */
export interface ChartWords { words: readonly string[] }
/** A name printed as it is: a material number (1.4301) is not a decimal. */
export interface ChartName { name: string }
export interface ChartNumber {
  value: number;
  decimals: number;
  signed?: true;
  /** Without the zeros at the end. */
  trim?: true;
}

export interface ToolDef {
  id: ToolId;
  inputs: readonly InputDef[];
  /** Values of the example that depend on the rates; they replace `initial`. It must give a result. */
  example?: (rates: readonly ToolRate[]) => ToolValues;
  compute: (values: ToolValues, rates: readonly ToolRate[]) => ToolResult | null;
  outputs: readonly OutputDef[];
  /** Formula lines: symbols and numbers only, the same in every language (decimal point is localized). */
  formula: readonly string[];
  sources: readonly SourceDef[];
  /** File in expected/ that a second implementation has to pass. */
  expectedFile: string;
  /** Prints a price: the page says that it is not an offer. */
  notOffer?: true;
  charts: (values: ToolValues, rates: readonly ToolRate[]) => readonly ChartDef[];
  /** What the quote form gets: a fixed process or the input that holds it, and the part fields taken from the inputs.
   *  thickness, quantity and processFrom are names of inputs; fields() gives ready values of the form. */
  quote: {
    process: string; processFrom?: string; thickness?: string; quantity?: string; bending?: true;
    material?: (values: ToolValues) => { material: string; materialSubtype?: string } | null;
    fields?: (values: ToolValues) => { tolerance?: string; surfaceRoughness?: string; surfaceTreatment?: string };
  };
}

export interface ToolTexts {
  name: string;
  title: string;
  description: string;
  h1: string;
  lead: string;
  /** One sentence that explains the formula in words. */
  formula: string;
  notes: string[];
  /** Headings of the charts, in the order of ToolDef.charts. */
  charts: string[];
}

export interface ToolsText {
  ui: {
    nav: string; indexTitle: string; indexDescription: string; indexH1: string; indexLead: string; indexList: string;
    inputs: string; result: string; formula: string; source: string; notes: string; other: string; all: string;
    invalid: string; range: string; quote: string; quoteHint: string; quoteHintQuantity: string; from: string; ctaTitle: string; ctaText: string; contact: string;
    notOffer: string;
    /** In front of the link to a calculator below an article. */
    article: string;
  };
  families: Record<FamilyId, string>;
  words: Record<string, string>;
  labels: Record<string, string>;
  tools: Record<ToolId, ToolTexts>;
}
