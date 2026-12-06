// Column masks for every non-service principal (PHASE7_SPEC.md §4.6.3, F7-26). The code states the rule only.
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-3 implements the bodies.

export interface MaskSpec {
  /** Replaces the column wherever it is read (select, embed, filter, order, RETURNING). */
  expr(r: string): string;
  /** What the mask shows for a stored protected value. */
  marker: string;
  /** refuse: a written value containing the marker → 42501; keep: §4.6.3. */
  onWrite: 'refuse' | 'keep';
  /** 'keep' only: SQL true for rows whose stored value is protected. */
  protectedRow?(r: string): string;
}

/** table -> column -> mask (stub: empty until WP7-3). */
export const MASKS: Readonly<Record<string, Readonly<Record<string, MaskSpec>>>> = {};
