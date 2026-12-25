// Small helpers of the tool definitions. No tables here: whatever stands in this file is loaded by every calculator page.
import type { ChartNumber, ToolValues } from '../types';

/** Below 100 g a weight is printed in grams, so a small part never weighs "0 kg". */
export const GRAMS = { below: 0.1, factor: 1000, unit: 'g', digits: 3 } as const;

export const n = (v: ToolValues, id: string): number => Number(v[id]);
export const s = (v: ToolValues, id: string): string => String(v[id]);
export const num = (value: number, decimals: number, signed?: true): ChartNumber => ({ value, decimals, ...(signed ? { signed } : {}) });
/** Without the zeros at the end: 50, 6.3, 0.025. */
export const trimmed = (value: number, decimals: number): ChartNumber => ({ value, decimals, trim: true });
