import { describe, expect, it } from 'vitest';
import { fixed, rounded } from '../../src/business/measure';

describe('rounding of a measured number', () => {
  it('half goes up, whatever the computer holds', () => {
    expect([0.965, 0.965 - 1e-12, 0.965 + 1e-12, 1.005, 2.675, 153.4557519].map((n) => rounded(n))).toEqual([0.97, 0.97, 0.97, 1.01, 2.68, 153.46]);
    expect([rounded(0.9649), rounded(44.95, 1), rounded(-0.001), rounded(12), rounded(-3.416)]).toEqual([0.96, 45, -0, 12, -3.42]);
  });

  it('the same after the browser sent it with six decimals', () => {
    for (const n of [0.965000000000002, 2.0319999999, 88.8049999997, 17.4450000001]) expect(rounded(n)).toBe(rounded(Math.round(n * 1e6) / 1e6));
  });

  it('in a column with all its decimals', () => {
    expect([fixed(0.965), fixed(2.032), fixed(20, 1), fixed(-0.001)]).toEqual(['0.97', '2.03', '20.0', '0.00']);
  });
});
