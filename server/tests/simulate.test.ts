import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ASSUMED, follow, makePatients, Patient, resultsTable, SCHEDULES, SEED } from "../scripts/simulate";

const [app, every14, every21] = SCHEDULES;

// 2026-01-05 is a Monday, and the fixed schedules check on that day and every 14 or 21 days after.
const patient: Patient = {
  sentOn: "2026-01-05",
  isUrgent: false,
  faxes: ["confirmed"],
  confirmDays: 10,
  dateStraightAway: true,
  waitlistMonths: [1, 3],
  waitDays: 45,
  noticeDays: 14,
  reportDays: 7,
};

describe("following one referral, worked out by hand", () => {
  it("everything goes well: date on day 10, seen on day 24, report on day 31", () => {
    expect(follow(patient, app).checks).toBe(0); // the first check would be on day 14
    expect(follow(patient, every14).checks).toBe(2); // days 14 and 28
    expect(follow(patient, every21).checks).toBe(1); // day 21
  });

  it("a lost fax is noticed at the first check", () => {
    const lost: Patient = { ...patient, faxes: ["never_arrived", "confirmed"] };
    expect(follow(lost, app).daysToNoticeFax).toEqual([14]);
    expect(follow({ ...lost, isUrgent: true }, app).daysToNoticeFax).toEqual([3]);
    expect(follow({ ...lost, isUrgent: true }, every21).daysToNoticeFax).toEqual([21]);
  });

  it("each lost fax counts, and is measured from when it was last sent", () => {
    const twice: Patient = { ...patient, isUrgent: true, faxes: ["never_arrived", "never_arrived", "confirmed"] };
    // Sent Monday, noticed Thursday and sent again. Due Sunday, so checked on Friday.
    expect(follow(twice, app).daysToNoticeFax).toEqual([3, 1]);
  });

  it("an urgent fax sent on Wednesday is checked on Friday, but a routine check on a Saturday waits for Monday", () => {
    const wednesday: Patient = { ...patient, sentOn: "2026-01-07", isUrgent: true, faxes: ["not_attached"] };
    expect(follow(wednesday, app).daysToNoticeFax).toEqual([2]);
    const saturday: Patient = { ...patient, sentOn: "2026-01-10", faxes: ["not_attached"] };
    expect(follow(saturday, app).daysToNoticeFax).toEqual([16]);
  });

  it("a waitlisted patient's date is learned at the next check, or too late", () => {
    // The office confirms on day 10, so the app asks 30 days later: day 40, a Saturday, so Monday, day 42.
    // It is told 1 to 3 months and asks again on day 72. The office set the date on day 45.
    const waiting: Patient = { ...patient, dateStraightAway: false, noticeDays: 42 };
    expect(follow(waiting, app)).toMatchObject({ daysToLearnDate: 27, learnedTooLate: false });
    expect(follow(waiting, every14)).toMatchObject({ daysToLearnDate: 11, learnedTooLate: false }); // day 56
    // With only 14 days' notice, the patient is seen on day 59, before the app asks.
    expect(follow({ ...waiting, noticeDays: 14 }, app)).toMatchObject({ daysToLearnDate: null, learnedTooLate: true });
  });
});

it("makes the same patients for the same seed, close to the front desk's estimates", () => {
  const patients = makePatients(SEED);
  expect(patients).toEqual(makePatients(SEED));
  expect(patients).not.toEqual(makePatients(SEED + 1));
  expect(patients).toHaveLength(520);

  const share = (test: (p: Patient) => boolean) => patients.filter(test).length / patients.length;
  expect(Math.abs(share((p) => p.isUrgent) - 0.25)).toBeLessThan(0.05);
  expect(Math.abs(share((p) => p.faxes[0] !== "confirmed") - 0.35)).toBeLessThan(0.05);
  expect(Math.abs(share((p) => p.dateStraightAway) - 0.2)).toBeLessThan(0.05);
  const { urgent, routine } = ASSUMED.dateStraightAway;
  expect(ASSUMED.urgent * urgent + (1 - ASSUMED.urgent) * routine).toBeCloseTo(0.2);
});

it("the README shows exactly what the simulation gives", () => {
  expect(readFileSync(join(__dirname, "../../README.md"), "utf8")).toContain(resultsTable(SEED));
});
