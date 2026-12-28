// The fit score of a request (roadmap WP 4.3): fixed rules, no model, no database. Used by the intake card, the
// dashboard, and later by the Techpilot ranking (WP 6.1), the drawing check (WP 10.1) and WP 10.2.
//
// Rules
//   - Every rule answers 'yes', 'partly' (some parts), 'no' or 'not_checked', with a sentence. The score is the average of
//     the rules that were checked (each counts the same, 'partly' by its share of parts), 0 to 100. So a rule that was not
//     checked neither lowers nor raises it; null = nothing could be checked. Rank with `checked` next to `score`.
//   - A limit (size, quantity, tolerance, countries) comes only from what the owner entered on the switch
//     agent.missing_info (limitsOf). An empty field is no limit: 'not_checked', never a guess.
//   - A fact the customer did not give is 'not_checked' for process, size, quantity, tolerance and country. "Material
//     known" and "Drawing present" ask exactly that, so there it is 'no'.
//   - Sentences hold numbers and codes only, no text of the customer: they go on cards and into step results.

import { MACHINING_PROCESSES, OFFERED_PROCESSES, SHEET_PROCESSES, UNCONFIRMED_PROCESSES, type PartFacts, type RequestFacts } from './request-facts';

/** The flag whose value holds the limits; they count whether it is on or off. */
export const FIT_LIMITS_FLAG = 'agent.missing_info';

/** null = the owner has not confirmed one. */
export interface FitLimits {
  max_size_sheet_mm: number | null;
  max_size_cnc_mm: number | null;
  min_quantity: number | null;
  max_quantity: number | null;
  /** Tightest tolerance held, +/- mm. */
  min_tolerance_mm: number | null;
  /** Codes or names; null = not confirmed. */
  countries: readonly string[] | null;
}

export const NO_LIMITS: FitLimits = Object.freeze({ max_size_sheet_mm: null, max_size_cnc_mm: null, min_quantity: null, max_quantity: null, min_tolerance_mm: null, countries: null });

export const FIT_RULES = { process: 'Process offered', material: 'Material known', size: 'Size', quantity: 'Quantity', tolerance: 'Tolerance', country: 'Country served', drawing: 'Drawing present' } as const;
export type FitRule = keyof typeof FIT_RULES;
export type FitResult = 'yes' | 'partly' | 'no' | 'not_checked';

export interface FitRuleResult {
  rule: FitRule;
  label: string;
  result: FitResult;
  /** 0 to 1 = share of the parts that pass; null when not checked. */
  share: number | null;
  reason: string;
}

export interface FitScore {
  score: number | null;
  /** Rules that were checked, of `rules.length`. */
  checked: number;
  rules: FitRuleResult[];
}

/** Country names of the quote form (src/components/quote-form/countries.ts; a test compares them) and common short forms. */
const COUNTRY_CODES: Readonly<Record<string, string>> = {
  austria: 'AT', belgium: 'BE', bulgaria: 'BG', croatia: 'HR', cyprus: 'CY', 'czech republic': 'CZ', czechia: 'CZ', denmark: 'DK', estonia: 'EE',
  finland: 'FI', france: 'FR', germany: 'DE', deutschland: 'DE', greece: 'GR', hungary: 'HU', ireland: 'IE', italy: 'IT', latvia: 'LV', lithuania: 'LT',
  luxembourg: 'LU', malta: 'MT', netherlands: 'NL', poland: 'PL', portugal: 'PT', romania: 'RO', slovakia: 'SK', slovenia: 'SI',
  spain: 'ES', sweden: 'SE', iceland: 'IS', liechtenstein: 'LI', norway: 'NO', switzerland: 'CH', 'united kingdom': 'GB', uk: 'GB',
};

/** One spelling per country: the two-letter code when it is known, else the name in lower case. */
export function countryKey(v: string): string {
  const s = v.trim().toLowerCase().replace(/\s+/g, ' ');
  return COUNTRY_CODES[s] ?? (/^[a-z]{2}$/.test(s) ? s.toUpperCase() : s);
}

/** The confirmed limits of the flag's value; anything that is not a usable value is "not confirmed". */
export function limitsOf(value: Readonly<Record<string, unknown>> | null | undefined): FitLimits {
  const num = (k: string): number | null => {
    const v = value?.[k];
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  };
  const list = Array.isArray(value?.countries) ? value.countries.filter((c): c is string => typeof c === 'string' && c.trim() !== '') : [];
  return {
    max_size_sheet_mm: num('max_size_sheet_mm'),
    max_size_cnc_mm: num('max_size_cnc_mm'),
    min_quantity: num('min_quantity'),
    max_quantity: num('max_quantity'),
    min_tolerance_mm: num('min_tolerance_mm'),
    countries: list.length ? list : null,
  };
}

const has = (list: readonly string[], v: string | null): boolean => v !== null && list.includes(v);

/** Share of the parts that pass; test answers null for a part it cannot judge. */
function byPart(rule: FitRule, parts: readonly PartFacts[], test: (p: PartFacts) => boolean | null, say: { yes: string; no: string; open: string }): FitRuleResult {
  const judged = parts.map(test).filter((r): r is boolean => r !== null);
  const label = FIT_RULES[rule];
  if (judged.length === 0) return { rule, label, result: 'not_checked', share: null, reason: say.open };
  const passed = judged.filter(Boolean).length;
  const share = passed / judged.length;
  // The number belongs to the words before it: how many pass after "recognised", how many do not after "not recognised".
  const counted = share === 1 ? passed : judged.length - passed;
  const of = parts.length > 1 ? ` (${counted} of ${judged.length} parts${judged.length < parts.length ? `, ${parts.length - judged.length} not checked` : ''})` : '';
  return { rule, label, result: share === 1 ? 'yes' : share === 0 ? 'no' : 'partly', share, reason: `${share === 1 ? say.yes : say.no}${of}` };
}

export function fitScore(facts: RequestFacts, limits: FitLimits = NO_LIMITS): FitScore {
  const { parts } = facts;
  const { min_quantity: qMin, max_quantity: qMax, min_tolerance_mm: tol, countries } = limits;
  const sizeLimit = (p: PartFacts): number | null =>
    has(SHEET_PROCESSES, p.process) ? limits.max_size_sheet_mm : has(MACHINING_PROCESSES, p.process) ? limits.max_size_cnc_mm : null;
  const range = [qMin === null ? '' : `from ${qMin}`, qMax === null ? '' : `up to ${qMax}`].filter(Boolean).join(' ');
  const sizes = [limits.max_size_sheet_mm === null ? '' : `sheet ${limits.max_size_sheet_mm} mm`, limits.max_size_cnc_mm === null ? '' : `machining ${limits.max_size_cnc_mm} mm`].filter(Boolean).join(', ');
  const noLimit = 'no confirmed limit';

  const rules: FitRuleResult[] = [
    byPart('process', parts, (p) => (p.process === null || has(UNCONFIRMED_PROCESSES, p.process) ? null : has(OFFERED_PROCESSES, p.process)), {
      yes: 'offered', no: 'not offered', open: parts.some((p) => p.process !== null) ? 'not confirmed that it is offered' : 'the request names no process',
    }),
    byPart('material', parts, (p) => p.material_known, { yes: 'recognised', no: 'not given or not recognised', open: 'no parts' }),
    byPart('size', parts, (p) => {
      const max = sizeLimit(p);
      return max === null || p.size_mm === null || p.size_mm.length === 0 ? null : Math.max(...p.size_mm) <= max;
    }, { yes: `within the limit: ${sizes}`, no: `over the limit: ${sizes}`, open: sizes ? 'size not known, or no confirmed limit for the process' : noLimit }),
    byPart('quantity', parts, (p) => (p.quantity === null || !range ? null : (qMin === null || p.quantity >= qMin) && (qMax === null || p.quantity <= qMax)), {
      yes: `within the limit: ${range}`, no: `outside the limit: ${range}`, open: range ? 'quantity not known' : noLimit,
    }),
    byPart('tolerance', parts, (p) => (p.tolerance_mm === null || tol === null ? null : p.tolerance_mm >= tol), {
      yes: `not tighter than ±${tol} mm`, no: `tighter than ±${tol} mm`, open: tol === null ? noLimit : 'no tolerance given as a number',
    }),
    countryRule(facts.country, countries),
    byPart('drawing', parts, (p) => p.drawing, { yes: 'file attached', no: 'no drawing or CAD file', open: parts.length ? 'the source does not say' : 'no parts' }),
  ];
  const shares = rules.map((r) => r.share).filter((s): s is number => s !== null);
  return { score: shares.length ? Math.round((shares.reduce((a, b) => a + b, 0) / shares.length) * 100) : null, checked: shares.length, rules };
}

function countryRule(country: string | null, served: readonly string[] | null): FitRuleResult {
  const base = { rule: 'country' as const, label: FIT_RULES.country };
  if (served === null) return { ...base, result: 'not_checked', share: null, reason: 'no confirmed list of countries' };
  if (country === null) return { ...base, result: 'not_checked', share: null, reason: 'country not known' };
  const ok = new Set(served.map(countryKey)).has(countryKey(country));
  return { ...base, result: ok ? 'yes' : 'no', share: ok ? 1 : 0, reason: ok ? 'on the list' : 'not on the list' };
}
