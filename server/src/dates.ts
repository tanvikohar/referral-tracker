/**
 * Arithmetic on calendar dates, written as "YYYY-MM-DD" strings.
 *
 * Every calculation is done in UTC, where each day is exactly 24 hours. In
 * local time, daylight saving makes one day 23 hours and another 25, which can
 * push a result onto the wrong day. These strings also sort in date order, so
 * `a < b` means "a is earlier than b".
 */
export type CalendarDate = string;

const MS_PER_DAY = 86_400_000;

function toUtc(date: CalendarDate): Date {
  const d = new Date(`${date}T00:00:00Z`);
  // JavaScript turns some impossible dates, like Feb 30, into Mar 2. Converting
  // back and comparing catches those as well as plain nonsense.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(d.getTime()) || fromUtc(d) !== date) {
    throw new RangeError(`Not a calendar date: "${date}"`);
  }
  return d;
}

function fromUtc(d: Date): CalendarDate {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: CalendarDate, days: number): CalendarDate {
  return fromUtc(new Date(toUtc(date).getTime() + days * MS_PER_DAY));
}

/** Jan 31 + 1 month is the last day of February, not a day in March. */
export function addMonths(date: CalendarDate, months: number): CalendarDate {
  const d = toUtc(date);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + months;
  // Day 0 of a month is the last day of the month before it.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return fromUtc(new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay))));
}

/** Days from `from` to `to`. Negative if `to` is earlier. */
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return (toUtc(to).getTime() - toUtc(from).getTime()) / MS_PER_DAY;
}

/** 0 is Sunday, 6 is Saturday. */
export function dayOfWeek(date: CalendarDate): number {
  return toUtc(date).getUTCDay();
}
