// Working days in Greece: the one place where a lead time in working days becomes a date (orders, choices of a quote,
// the partner's mail). Pure; the server and the browser use it.
//
// Rules
//   - A working day is Monday to Friday and no Greek public holiday. The parts are made in Heraklion, so the Greek
//     calendar counts for every customer.
//   - The day of the order does not count; the first working day after it is day 1. Days are UTC calendar days.
//   - Holidays with a fixed date: 1 and 6 January, 25 March, 1 May, 15 August, 28 October, 25 and 26 December. Holidays that
//     move with Orthodox Easter: Clean Monday (48 days before), Good Friday, Easter Monday, Whit Monday (50 days after).
//     Clean Monday, Good Friday, Whit Monday and 28 October are kept by custom or agreement in private companies; they
//     are left out so that a date is rather a day late than a day early.
//   - Not known here: 1 May moved to another day by decree (it happens when it falls on a Sunday or in the Easter week),
//     the local holiday of Heraklion (11 November) and holidays of the company.

const DAY_MS = 86_400_000;

/** Month and day of the holidays with a fixed date. */
const FIXED: ReadonlySet<string> = new Set(['01-01', '01-06', '03-25', '05-01', '08-15', '10-28', '12-25', '12-26']);
/** Days from Orthodox Easter Sunday. */
const MOVABLE: readonly number[] = [-48, -2, 1, 50];

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Orthodox Easter Sunday as a UTC time: the Julian rule (Meeus), 13 days later in our calendar. Right for 1900 to 2099. */
export function orthodoxEaster(year: number): number {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  const n = d + e + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1 + 13);
}

/** Is the UTC day of `ms` a public holiday in Greece? */
export function isGreekHoliday(ms: number): boolean {
  const day = isoDay(ms);
  if (FIXED.has(day.slice(5))) return true;
  const easter = orthodoxEaster(Number(day.slice(0, 4)));
  return MOVABLE.some((n) => isoDay(easter + n * DAY_MS) === day);
}

export function isWorkingDay(ms: number): boolean {
  return ![0, 6].includes(new Date(ms).getUTCDay()) && !isGreekHoliday(ms);
}

/** The day n working days after `from`, as YYYY-MM-DD. */
export function addWorkingDays(from: Date, n: number): string {
  let day = Date.parse(`${from.toISOString().slice(0, 10)}T00:00:00Z`);
  for (let left = n; left > 0; ) {
    day += DAY_MS;
    if (isWorkingDay(day)) left--;
  }
  return isoDay(day);
}
