// Lost reasons (src/business/quote-outcomes.ts): which source counts, and the sums by month.
import { describe, expect, it } from 'vitest';
import { countedOutcomes, reasonsByMonth, type OutcomeSource, type QuoteOutcomeRow } from '../../src/business/quote-outcomes';

const row = (rfq_id: string, reason: string, source: OutcomeSource, created_at = '2026-11-03T10:00:00Z', quote_version = 1): QuoteOutcomeRow => ({ rfq_id, quote_version, reason, source, created_at });

describe('quote outcomes', () => {
  it('one reason per quote and version: staff before link before reply', () => {
    const rows = [row('a', 'price', 'reply'), row('a', 'delivery_time', 'link'), row('b', 'other', 'staff'), row('b', 'price', 'link'), row('a', 'price', 'reply', undefined, 2)];
    expect(countedOutcomes(rows).map((r) => [r.rfq_id, r.quote_version, r.reason]).sort()).toEqual([['a', 1, 'delivery_time'], ['a', 2, 'price'], ['b', 1, 'other']]);
  });

  it('months, newest first; an unknown code counts as other, an unreadable date is left out', () => {
    const months = reasonsByMonth([row('a', 'price', 'link', '2026-10-31T23:59:59Z'), row('b', 'price', 'link'), row('c', 'new_code', 'link'), row('d', 'price', 'link', 'x')]);
    expect(months.map((m) => [m.month, m.total, m.counts.price, m.counts.other])).toEqual([['2026-11', 2, 1, 1], ['2026-10', 1, 1, 0]]);
    expect(reasonsByMonth([])).toEqual([]);
  });
});
