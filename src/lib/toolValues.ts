// Entered values of a calculator (roadmap WP 7.6): text of the inputs to values, and the hand-over to the quote form
// through the address (?calc=<tool id>&<field>=<value>). Pure functions; the tool's definition decides what is valid.
//
// Rules
//   - Only inputs that count (InputDef.when) travel.
//   - Amounts never travel: not the visitor's own costs (inputs in EUR), not a result in EUR. A rough range must not
//     read like something that was agreed, and somebody's calculation is not our business.
import type { ToolRate } from '../../middleware/tools/rates';
import { isToolId, type ToolId } from '../../middleware/tools/slugs';
import type { InputDef, ToolDef, ToolsText, ToolValues } from '../../middleware/tools/types';
import { activeInputs, fieldLabel, invalidInputs, printInput, runTool } from '../../middleware/tools/view';
import { emptyPart, materialFits } from '@/components/quote-form/quoteOptions';
import type { PartDetails } from '@/components/quote-form/types';

export const CALC_PARAM = 'calc';

const isAmount = (i: InputDef): boolean => i.kind === 'number' && i.unit === 'EUR';

/** The line below the quote button: what travels. A tool that asks for amounts hands over the quantity only (a test compares). */
export const quoteHint = (def: ToolDef, text: ToolsText): string => (def.inputs.some(isAmount) ? text.ui.quoteHintQuantity : text.ui.quoteHint);

/** "2,5" and "2.5" are the same number; anything else than one plain number is NaN. */
export function parseEntered(text: string): number {
  const s = text.trim().replace(',', '.').replace('−', '-');
  return /^-?\d+(\.\d+)?$|^-?\.\d+$/.test(s) ? Number(s) : NaN;
}

export function valuesFrom(def: ToolDef, entered: Readonly<Record<string, string>>): ToolValues {
  return Object.fromEntries(def.inputs.map((i) => [i.id, i.kind === 'number' ? parseEntered(entered[i.id] ?? '') : entered[i.id] ?? '']));
}

/** The query string that carries the values; '' when one of them is not valid. */
export function quoteQuery(def: ToolDef, values: ToolValues, rates: readonly ToolRate[]): string {
  if (invalidInputs(def, values, rates).length > 0) return '';
  const q = new URLSearchParams({ [CALC_PARAM]: def.id });
  for (const i of activeInputs(def, values)) if (!isAmount(i)) q.set(i.id, String(values[i.id]));
  return `?${q.toString()}`;
}

/** The tool an address names. */
export function toolOfQuery(search: string): ToolId | null {
  const id = new URLSearchParams(search).get(CALC_PARAM);
  return isToolId(id) ? id : null;
}

/** The values of an address for its tool, or null when one that counts is missing or out of range. Values that do not
 *  count, and amounts, are those of the example. */
export function valuesFromQuery(def: ToolDef, search: string, rates: readonly ToolRate[]): ToolValues | null {
  if (toolOfQuery(search) !== def.id) return null;
  const q = new URLSearchParams(search);
  const values = valuesFrom(def, Object.fromEntries(def.inputs.map((i) => [i.id, q.get(i.id) ?? ''])));
  const active = new Set(activeInputs(def, values));
  for (const i of def.inputs) if (isAmount(i) || !active.has(i)) values[i.id] = i.initial;
  return invalidInputs(def, values, rates).length > 0 ? null : values;
}

/** The part the quote form gets (its name comes from renumberParts there): known fields filled in, everything entered and calculated in the comments. */
export function partFromValues(def: ToolDef, values: ToolValues, rates: readonly ToolRate[], text: ToolsText, lang: string): PartDetails {
  const { thickness, quantity, bending, processFrom } = def.quote;
  const wanted = processFrom ? String(values[processFrom]) : def.quote.process;
  const material = def.quote.material?.(values) ?? null;
  // A material the form does not list for the process (titanium, POM as sheet) would show as an empty choice.
  const process = !material || materialFits(wanted, material.material, material.materialSubtype ?? '') ? wanted : 'not-sure';
  const amounts = new Set(def.outputs.filter((o) => o.money || o.unit.startsWith('EUR')).map((o) => o.id));
  const results = (runTool(def, values, rates, text, lang) ?? []).filter((r) => !amounts.has(r.id));
  return emptyPart('', {
    process,
    comments: [
      `${text.ui.from}: ${text.tools[def.id].name}`,
      ...activeInputs(def, values).filter((i) => !isAmount(i)).map((i) => `${fieldLabel(text, i.id)}: ${printInput(def, i.id, values, text, lang)}`),
      ...results.map((r) => `${r.label}: ${r.value}`),
    ].join('\n'),
    ...(thickness ? { thickness: String(values[thickness]) } : {}),
    ...(quantity ? { quantity: Number(values[quantity]) } : {}),
    ...(bending ? { needsBending: true } : {}),
    ...def.quote.fields?.(values),
    ...(material ?? {}),
  });
}
