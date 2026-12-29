// Working days in Greece (browser test, remark 4: "21 working days" on the quote became 21 calendar days on the order).

import { describe, expect, it } from 'vitest';
import { workingDaysOfSpeed } from '../../src/business/quote-options';
import { addWorkingDays, isGreekHoliday, orthodoxEaster } from '../../src/business/working-days';

const day = (iso: string) => new Date(`${iso}T10:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

describe('working days', () => {
  it('the order of the browser test: 29 December 2026 and 21 working days end on 29 January, not on 19 January', () => {
    // Without 1 January (Friday) and 6 January (Wednesday).
    expect(addWorkingDays(day('2026-12-29'), 21)).toBe('2027-01-29');
  });

  it.each([
    ['2026-10-09', 1, '2026-10-12'], // Friday
    ['2026-10-10', 5, '2026-10-16'], // Saturday
    ['2026-10-11', 1, '2026-10-12'], // Sunday
    ['2026-10-26', 2, '2026-10-29'], // over 28 October
    ['2026-12-24', 1, '2026-12-28'], // over Christmas
    ['2026-04-09', 1, '2026-04-14'], // over Good Friday and Easter Monday (Orthodox Easter 12 April)
    ['2026-10-12', 0, '2026-10-12'],
  ])('%s and %i working days: %s', (from, n, to) => {
    expect(addWorkingDays(day(from), n)).toBe(to);
  });

  it('the time of the day changes nothing', () => {
    for (const time of ['00:00:00', '12:00:00', '23:59:59']) expect(addWorkingDays(new Date(`2026-10-09T${time}Z`), 1)).toBe('2026-10-12');
  });

  it('knows Orthodox Easter', () => {
    const known = { 2000: '2000-04-30', 2008: '2008-04-27', 2016: '2016-05-01', 2021: '2021-05-02', 2023: '2023-04-16', 2024: '2024-05-05', 2025: '2025-04-20', 2026: '2026-04-12', 2027: '2027-05-02', 2028: '2028-04-16', 2029: '2029-04-08', 2030: '2030-04-28' };
    for (const [year, date] of Object.entries(known)) expect(iso(orthodoxEaster(Number(year))), year).toBe(date);
  });

  it('knows the public holidays of a year, and no other day', () => {
    const year = Array.from({ length: 365 }, (_, i) => Date.UTC(2027, 0, 1 + i)).filter(isGreekHoliday).map(iso);
    expect(year).toEqual(['2027-01-01', '2027-01-06', '2027-03-15', '2027-03-25', '2027-04-30', '2027-05-01', '2027-05-03', '2027-06-21', '2027-08-15', '2027-10-28', '2027-12-25', '2027-12-26']);
  });

  it('the speeds of the quote form; without one the time the offer names', () => {
    expect(['urgent', 'express', 'standard', null, undefined, '', 'toString'].map(workingDaysOfSpeed)).toEqual([7, 14, 21, 21, 21, 21, 21]);
  });
});
