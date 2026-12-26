import type { CalendarDate } from "./dates";

const edmonton = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Edmonton",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * The calendar date at the clinic. The server may run in UTC, where it is
 * already tomorrow during the evening in Edmonton.
 */
export function todayInEdmonton(now: Date = new Date()): CalendarDate {
  const parts = Object.fromEntries(edmonton.formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
