// Score of the evaluation set (roadmap WP 10.1). A planted gap counts as found when the check names it, as missing or
// with "please check". A false "missing" is a point stated as sure that was not planted; a wrong "please check" is counted
// apart, because the page asks the visitor to look and does not state an error.

import type { CheckResult } from '../../../shared/src/business/drawing-check';
import { expectedOf, type DrawingSpec } from './drawings';

export interface Score {
  drawings: number;
  planted: number;
  found: number;
  false_missing: number;
  please_check: number;
  price_planted: number;
  price_found: number;
  false_price: number;
  cost_usd: number;
  /** What went wrong, per drawing. */
  problems: string[];
}

export const TARGET_FOUND = 0.9;
export const TARGET_FALSE_PER_DRAWING = 1;

export function score(rows: ReadonlyArray<{ spec: DrawingSpec; result: CheckResult | null; cost_usd?: number }>): Score {
  const s: Score = { drawings: rows.length, planted: 0, found: 0, false_missing: 0, please_check: 0, price_planted: 0, price_found: 0, false_price: 0, cost_usd: 0, problems: [] };
  for (const { spec, result, cost_usd } of rows) {
    const want = expectedOf(spec);
    s.cost_usd += cost_usd ?? 0;
    s.planted += want.missing.length;
    s.price_planted += want.price.length;
    if (!result || result.is_drawing !== want.is_drawing) {
      s.problems.push(`${spec.id}: ${result ? `is_drawing ${result.is_drawing}` : 'no result'}`);
      if (!result) continue;
    }
    const named = new Set<string>(result.missing.map((p) => p.code));
    const priced = new Set<string>(result.price.map((p) => p.code));
    const lost = [...want.missing.filter((c) => !named.has(c)), ...want.price.filter((c) => !priced.has(c))];
    s.found += want.missing.filter((c) => named.has(c)).length;
    s.price_found += want.price.filter((c) => priced.has(c)).length;
    const extra = result.missing.filter((p) => !want.missing.includes(p.code));
    const wrong = extra.filter((p) => p.state === 'sure').map((p) => p.code);
    s.false_missing += wrong.length;
    s.please_check += extra.length - wrong.length;
    const falsePrice = result.price.filter((p) => p.state === 'sure' && !want.price.includes(p.code)).map((p) => p.code);
    s.false_price += falsePrice.length;
    if (lost.length + wrong.length + falsePrice.length > 0) s.problems.push(`${spec.id}: not found [${lost.join(', ')}], falsely missing [${wrong.join(', ')}], false price point [${falsePrice.join(', ')}]`);
  }
  return s;
}

export const passes = (s: Score): boolean => s.planted > 0 && s.found / s.planted >= TARGET_FOUND && s.false_missing / s.drawings <= TARGET_FALSE_PER_DRAWING;

export function report(s: Score): string {
  const pct = (a: number, b: number): string => (b === 0 ? 'none' : `${((100 * a) / b).toFixed(1)} % (${a} of ${b})`);
  return [
    `drawings: ${s.drawings}`,
    `planted gaps found: ${pct(s.found, s.planted)}, target ${100 * TARGET_FOUND} %`,
    `false "missing" per drawing: ${(s.false_missing / s.drawings).toFixed(2)}, target at most ${TARGET_FALSE_PER_DRAWING}; wrong "please check" per drawing: ${(s.please_check / s.drawings).toFixed(2)}`,
    `price points found: ${pct(s.price_found, s.price_planted)}, false ones: ${s.false_price}`,
    ...(s.cost_usd > 0 ? [`cost: ${s.cost_usd.toFixed(4)} USD, ${(s.cost_usd / s.drawings).toFixed(4)} USD per check (list price)`] : ['cost: none (simulated reader)']),
    ...s.problems.map((p) => `  ${p}`),
  ].join('\n');
}
