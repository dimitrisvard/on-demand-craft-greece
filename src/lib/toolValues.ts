// Entered values of a calculator (roadmap WP 7.6): text of the inputs to values, and the hand-over to the quote form
// through the address (?calc=<tool id>&<field>=<value>). Pure functions; the registry decides what is valid.
import type { AreaRate } from '../../middleware/tools/compute/laserCost';
import { TOOLS } from '../../middleware/tools/registry';
import { isToolId, type ToolId } from '../../middleware/tools/slugs';
import type { ToolDef, ToolsText, ToolValues } from '../../middleware/tools/types';
import { fieldLabel, invalidInputs, printInput, runTool } from '../../middleware/tools/view';
import { emptyPart, materialFits } from '@/components/quote-form/quoteOptions';
import type { PartDetails } from '@/components/quote-form/types';

export const CALC_PARAM = 'calc';

/** "2,5" and "2.5" are the same number; anything else than one plain number is NaN. */
export function parseEntered(text: string): number {
  const s = text.trim().replace(',', '.').replace('−', '-');
  return /^-?\d+(\.\d+)?$|^-?\.\d+$/.test(s) ? Number(s) : NaN;
}

export function valuesFrom(def: ToolDef, entered: Readonly<Record<string, string>>): ToolValues {
  return Object.fromEntries(def.inputs.map((i) => [i.id, i.kind === 'number' ? parseEntered(entered[i.id] ?? '') : entered[i.id] ?? '']));
}

/** The query string that carries the values; '' when one of them is not valid. */
export function quoteQuery(id: ToolId, values: ToolValues, rates: readonly AreaRate[]): string {
  const def = TOOLS[id];
  if (invalidInputs(def, values, rates).length > 0) return '';
  const q = new URLSearchParams({ [CALC_PARAM]: id });
  for (const i of def.inputs) q.set(i.id, String(values[i.id]));
  return `?${q.toString()}`;
}

/** The tool and values of an address, or null when there are none or one is missing or out of range. */
export function valuesFromQuery(search: string, rates: readonly AreaRate[]): { id: ToolId; values: ToolValues } | null {
  const q = new URLSearchParams(search);
  const id = q.get(CALC_PARAM);
  if (!isToolId(id)) return null;
  const def = TOOLS[id];
  const values = valuesFrom(def, Object.fromEntries(def.inputs.map((i) => [i.id, q.get(i.id) ?? ''])));
  return invalidInputs(def, values, rates).length > 0 ? null : { id, values };
}

/** The part the quote form gets (its name comes from renumberParts there): known fields filled in, everything entered and calculated in the comments. */
export function partFromValues(id: ToolId, values: ToolValues, rates: readonly AreaRate[], text: ToolsText, lang: string): PartDetails {
  const def = TOOLS[id];
  const { thickness, quantity, bending } = def.quote;
  const material = def.quote.material?.(values) ?? null;
  // A material the form does not list for the process (titanium, POM as sheet) would show as an empty choice.
  const process = !material || materialFits(def.quote.process, material.material, material.materialSubtype ?? '') ? def.quote.process : 'not-sure';
  // No price in the request: a rough range must not read like something that was agreed.
  const results = (runTool(id, values, rates, text, lang) ?? []).filter((r) => r.id !== 'cost_range_eur');
  return emptyPart('', {
    process,
    comments: [
      `${text.ui.from}: ${text.tools[id].name}`,
      ...def.inputs.map((i) => `${fieldLabel(text, i.id)}: ${printInput(def, i.id, values, text, lang)}`),
      ...results.map((r) => `${r.label}: ${r.value}`),
    ].join('\n'),
    ...(thickness ? { thickness: String(values[thickness]) } : {}),
    ...(quantity ? { quantity: Number(values[quantity]) } : {}),
    ...(bending ? { needsBending: true } : {}),
    ...(material ?? {}),
  });
}
