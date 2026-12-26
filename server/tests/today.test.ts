import { todayInEdmonton } from "../src/today";

it.each([
  ["evening in Edmonton, already tomorrow in UTC (summer)", "2026-06-11T05:59:59Z", "2026-06-10"],
  ["midnight in Edmonton (summer)", "2026-06-11T06:00:00Z", "2026-06-11"],
  ["New Year's Eve in Edmonton", "2027-01-01T05:00:00Z", "2026-12-31"],
])("%s", (_label, now, expected) => {
  expect(todayInEdmonton(new Date(now))).toBe(expected);
});
