// Lost reasons (src/business/quote-outcomes.ts): which source counts, and the sums by month.
import { describe, expect, it } from 'vitest';
import { countedOutcomes, reasonsByMonth, type OutcomeSource, type QuoteOutcomeRow } from '../../src/business/quote-outcomes';

const row = (rfq_id: string, reason: string, source: OutcomeSource, created_at = '2026-11-03T10:00:00Z', quote_version = 1, ended_at: string | null = null): QuoteOutcomeRow => ({ rfq_id, quote_version, reason, source, ended_at, created_at });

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

  it('counts in the month the quote ended, whenever the reason was given or corrected', () => {
    const month = (rows: QuoteOutcomeRow[]) => reasonsByMonth(rows).map((m) => [m.month, m.total, m.counts.price, m.counts.delivery_time]);
    // answered in October, corrected in December
    expect(month([row('a', 'price', 'link', '2026-10-05T10:00:00Z', 1, '2026-10-01T10:00:00Z'), row('a', 'delivery_time', 'staff', '2026-12-24T10:00:00Z', 1, '2026-10-01T10:00:00Z')])).toEqual([['2026-10', 1, 0, 1]]);
    // typed in December for a quote of September
    expect(month([row('b', 'price', 'staff', '2026-12-24T10:00:00Z', 1, '2026-09-30T10:00:00Z')])).toEqual([['2026-09', 1, 1, 0]]);
    // no end date known: the first answer
    expect(month([row('c', 'price', 'link', '2026-10-05T10:00:00Z'), row('c', 'delivery_time', 'staff', '2026-12-24T10:00:00Z')])).toEqual([['2026-10', 1, 0, 1]]);
  });
});
