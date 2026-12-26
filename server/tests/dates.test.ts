import { addDays, addMonths, dayOfWeek, daysBetween } from "../src/dates";

describe("addMonths", () => {
  it.each([
    ["a normal month", "2026-06-10", 1, "2026-07-10"],
    ["Jan 31 + 1 month", "2026-01-31", 1, "2026-02-28"],
    ["Jan 31 + 1 month in a leap year", "2028-01-31", 1, "2028-02-29"],
    ["Aug 31 + 1 month", "2026-08-31", 1, "2026-09-30"],
    ["into the next year", "2026-11-30", 3, "2027-02-28"],
    ["Feb 29 + 12 months", "2028-02-29", 12, "2029-02-28"],
    ["36 months", "2026-06-10", 36, "2029-06-10"],
  ])("%s", (_label, from, months, expected) => {
    expect(addMonths(from, months)).toBe(expected);
  });
});

describe("addDays and daysBetween", () => {
  it.each([
    ["over a month end", "2026-01-31", 1, "2026-02-01"],
    ["over a year end", "2026-12-31", 1, "2027-01-01"],
    ["Feb 28 in a normal year", "2027-02-28", 1, "2027-03-01"],
    ["Feb 28 in a leap year", "2028-02-28", 1, "2028-02-29"],
    ["when clocks go forward", "2026-03-07", 2, "2026-03-09"],
    ["when clocks go back", "2026-10-31", 2, "2026-11-02"],
  ])("%s", (_label, from, days, to) => {
    expect(addDays(from, days)).toBe(to);
    expect(addDays(to, -days)).toBe(from);
    expect(daysBetween(from, to)).toBe(days);
  });
});

it("knows the day of the week", () => {
  expect(dayOfWeek("2026-06-14")).toBe(0); // Sunday
  expect(dayOfWeek("2026-06-13")).toBe(6); // Saturday
});

it.each(["2026-02-30", "2027-02-29", "2026-13-01", "2026-6-1", "2026-06-10T00:00:00Z", ""])(
  "rejects %p, which is not a calendar date",
  (bad) => {
    expect(() => addDays(bad, 1)).toThrow(RangeError);
  },
);
