// The lead score (roadmap WP 6.4): fixed weights, one table, no input but the facts. Pure.
//
//   score = points reached / points that could be reached with the facts we know, as a number from 0 to 100
//
// Rules
//   - A fact that is unknown (null) is left out on both sides. So a company that could not be looked up (free mail, cap,
//     no answer, nothing found) neither lowers nor raises the score. Only a known fact counts for or against.
//   - `returning` counts only when it is true: a new customer is no bad sign.
//   - Hot = at least HOT_FROM, and at least HOT_MIN_KNOWN points were known. The second rule keeps a contact of whom we
//     know one good thing from being announced.
//   - Every line says what it gave (ScoreLine), so that a score can be read.
//   - The weights are a technical starting point, not measured. Change them here only, together with WEIGHTS_VERSION.

export const WEIGHTS_VERSION = 'v1';
export const HOT_FROM = 70;
export const HOT_MIN_KNOWN = 40;

/** null = not known. */
export interface LeadFacts {
  /** A drawing, CAD file or photo came with it. */
  files: boolean | null;
  /** Pieces over all parts. */
  quantity: number | null;
  /** Material or process is named. */
  specified: boolean | null;
  phone: boolean | null;
  /** Ordered before. */
  returning: boolean | null;
  employees: number | null;
  industry: string | null;
}
export const NO_FACTS: Readonly<LeadFacts> = Object.freeze({ files: null, quantity: null, specified: null, phone: null, returning: null, employees: null, industry: null });

type Bands = ReadonlyArray<readonly [from: number, points: number]>;

/** The one table. `bands`: points from this number on, largest first. */
export const WEIGHTS = {
  files: { label: 'Files attached', max: 20 },
  quantity: { label: 'Quantity', max: 20, bands: [[100, 20], [10, 14], [2, 7], [0, 0]] as Bands },
  specified: { label: 'Material or process named', max: 10 },
  phone: { label: 'Phone number given', max: 10 },
  returning: { label: 'Ordered before', max: 10 },
  employees: { label: 'Company size', max: 15, bands: [[50, 15], [10, 10], [2, 5], [0, 0]] as Bands },
  industry: { label: 'Industry that buys parts', max: 15 },
} as const satisfies Record<keyof LeadFacts, { label: string; max: number; bands?: Bands }>;

/** Words of an industry name (the provider uses the LinkedIn names) that stand for makers of physical products. */
export const PART_BUYING_INDUSTRY = /\b(machinery|mechanical|industrial|automation|manufactur\w*|automotive|aviation|aerospace|defen[cs]e|space|medical devices?|electronics?|electrical|semiconductors?|robotics|rail\w*|ship\w*|maritime|renewables?|energy|utilities|oil|mining|metals?|plastics|packaging|appliances|furniture|sporting goods|building materials|instruments?|hardware|tooling)\b/i;

export interface ScoreLine {
  key: keyof LeadFacts;
  label: string;
  points: number;
  max: number;
  /** The fact in words. */
  fact: string;
}
export interface LeadScore {
  /** null = nothing is known. */
  score: number | null;
  hot: boolean;
  /** Points that could be reached with the known facts. */
  known: number;
  lines: ScoreLine[];
  unknown: Array<keyof LeadFacts>;
}

const inBand = (bands: Bands, n: number): number => bands.find(([from]) => n >= from)?.[1] ?? 0;
const number = (v: number | null): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

export function scoreFacts(f: Readonly<LeadFacts>): LeadScore {
  const lines: ScoreLine[] = [];
  const unknown: Array<keyof LeadFacts> = [];
  const add = (key: keyof LeadFacts, points: number | null, fact: string): void => {
    if (points === null) unknown.push(key);
    else lines.push({ key, label: WEIGHTS[key].label, points, max: WEIGHTS[key].max, fact });
  };
  const yes = (key: 'files' | 'specified' | 'phone'): void => add(key, f[key] === null ? null : f[key] ? WEIGHTS[key].max : 0, f[key] ? 'yes' : 'no');

  const quantity = number(f.quantity);
  const employees = number(f.employees);
  yes('files');
  add('quantity', quantity === null ? null : inBand(WEIGHTS.quantity.bands, quantity), quantity === 1 ? '1 piece' : `${quantity} pieces`);
  yes('specified');
  yes('phone');
  add('returning', f.returning === true ? WEIGHTS.returning.max : null, 'yes');
  add('employees', employees === null ? null : inBand(WEIGHTS.employees.bands, employees), `${employees} employees`);
  add('industry', f.industry === null ? null : PART_BUYING_INDUSTRY.test(f.industry) ? WEIGHTS.industry.max : 0, f.industry ?? '');

  const known = lines.reduce((n, l) => n + l.max, 0);
  const reached = lines.reduce((n, l) => n + l.points, 0);
  const score = known === 0 ? null : Math.round((100 * reached) / known);
  return { score, hot: score !== null && score >= HOT_FROM && known >= HOT_MIN_KNOWN, known, lines, unknown };
}
