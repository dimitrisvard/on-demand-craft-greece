// The evaluation set of the free drawing check (eval/drawing-check/, roadmap WP 10.1) with the simulated reader: the set
// is what the acceptance asks for, the score counts correctly, and the PDFs are the same on every run. This says nothing
// about a real model; for that see eval/README.md.

import { describe, expect, it } from 'vitest';
import { MISSING_CODES, PRICE_CODES } from '../../../shared/src/business/drawing-check';
import { checkResult } from '../../../shared/src/business/drawing-check-rules';
import { DRAWINGS, expectedOf, renderDrawing } from '../../eval/drawing-check/drawings';
import { passes, score } from '../../eval/drawing-check/score';
import { simulatedReading } from '../../eval/drawing-check/simulated-reader';

const run = async () => Promise.all(DRAWINGS.map(async (spec) => ({ spec, result: checkResult(await simulatedReading(await renderDrawing(spec))) })));

describe('evaluation set', () => {
  it('has at least 20 drawings that plant every point at least once', () => {
    expect(DRAWINGS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(DRAWINGS.map((d) => d.id)).size).toBe(DRAWINGS.length);
    const planted = new Set(DRAWINGS.flatMap((d) => [...expectedOf(d).missing, ...expectedOf(d).price]));
    expect([...MISSING_CODES, ...PRICE_CODES].filter((c) => !planted.has(c))).toEqual([]);
  });

  it('gives the same bytes every time', async () => {
    expect(await renderDrawing(DRAWINGS[1])).toEqual(await renderDrawing(DRAWINGS[1]));
  });

  it('the simulated reader and the rules find every planted point and nothing else', async () => {
    const s = score(await run());
    expect(s).toMatchObject({ found: s.planted, false_missing: 0, please_check: 0, price_found: s.price_planted, false_price: 0, problems: [] });
  });

  it('the score fails on lost gaps, on false "missing" and on missing results', async () => {
    const rows = await run();
    expect(passes(score(rows))).toBe(true);
    expect(passes(score(rows.map((r) => ({ ...r, result: { ...r.result, missing: [] } }))))).toBe(false);
    expect(passes(score(rows.map((r) => ({ ...r, result: null }))))).toBe(false);
    const wild = score(rows.map((r) => ({ ...r, result: { ...r.result, missing: MISSING_CODES.map((code) => ({ code, state: 'sure' as const })) } })));
    expect(wild.false_missing / wild.drawings).toBeGreaterThan(1);
    expect(passes(wild)).toBe(false);
  });
});
