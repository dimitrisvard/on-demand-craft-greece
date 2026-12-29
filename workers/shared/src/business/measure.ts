// How a measured number is rounded for people: on the screen of the flat pattern, in its picture and on the shop drawing.
//
// Half of the last digit goes up, also where the computer holds a hair less: 0.965 is stored as 0.96499999999999996891, so
// toFixed(2) says 0.96 and Math.round(x * 100) / 100 says 0.97. One part showed both numbers for the same radius.

/** `n` with at most `digits` decimals. */
export function rounded(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(Number((n * f).toFixed(3))) / f;
}

/** The same with exactly `digits` decimals, for columns of numbers. */
export const fixed = (n: number, digits = 2): string => rounded(n, digits).toFixed(digits);
