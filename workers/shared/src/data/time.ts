// Timestamp functions for engine code (PHASE7_SPEC.md §4.3.2): re-exports of codec.ts. Bundled, never loaded by
// Node (scripts/phase7 imports codec.ts directly).

export { canonicalDate, canonicalTime, canonicalTimestamp, nowCanonical } from './codec';
