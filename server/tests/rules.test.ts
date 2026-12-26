import { addDays, dayOfWeek, daysBetween } from "../src/dates";
import { applyEvent, planNextCheck, ReferralEvent, ReferralFacts, ReferralState, Status } from "../src/rules";

// June 2026: the 10th is a Wednesday, the 13th a Saturday, the 14th a Sunday.
const TODAY = "2026-06-10";

const awaiting: ReferralFacts = {
  status: "awaiting_confirmation",
  isUrgent: false,
  sentOn: TODAY,
  waitlistToldOn: null,
  waitlistMinMonths: null,
  waitlistMaxMonths: null,
  appointmentOn: null,
  clinicVisitOn: null,
};
const confirmed: ReferralFacts = { ...awaiting, status: "confirmed" };
const waitlisted = (toldOn: string, minMonths: number): ReferralFacts => ({
  ...awaiting,
  status: "waitlisted",
  waitlistToldOn: toldOn,
  waitlistMinMonths: minMonths,
  waitlistMaxMonths: 36,
});
const booked = (appointmentOn: string, clinicVisitOn: string | null = null): ReferralFacts => ({
  ...awaiting,
  status: "booked",
  appointmentOn,
  clinicVisitOn,
});
const urgent = (r: ReferralFacts): ReferralFacts => ({ ...r, isUrgent: true });

type PlanCase = [label: string, referral: ReferralFacts, today: string, expected: string | null];
const check = (_label: string, referral: ReferralFacts, today: string, expected: string | null) =>
  expect(planNextCheck(referral, today).nextCheckOn).toBe(expected);

describe("planNextCheck: each status", () => {
  it.each<PlanCase>([
    ["awaiting: sent date + 14", awaiting, TODAY, "2026-06-24"],
    ["awaiting: counts from the sent date, not today", awaiting, "2026-06-18", "2026-06-24"],
    ["awaiting, urgent: sent date + 3", urgent({ ...awaiting, sentOn: "2026-06-09" }), "2026-06-09", "2026-06-12"],
    ["awaiting, sent long ago: already due", { ...awaiting, sentOn: "2026-05-01" }, TODAY, "2026-05-15"],
    ["confirmed: today + 30", confirmed, TODAY, "2026-07-10"],
    ["confirmed, urgent: today + 7", urgent(confirmed), TODAY, "2026-06-17"],
    ["closed: none", { ...awaiting, status: "closed" }, TODAY, null],
    ["closed, urgent: none", urgent({ ...awaiting, status: "closed" }), TODAY, null],
  ])("%s", check);
});

describe("planNextCheck: waitlist", () => {
  it.each<PlanCase>([
    ["6 months away (183 days): half is 92", waitlisted(TODAY, 6), TODAY, "2026-09-10"],
    ["61 days left: half, rounded up to 31", waitlisted(TODAY, 2), TODAY, "2026-07-11"],
    ["60 days left: 30", waitlisted(TODAY, 2), "2026-06-11", "2026-07-11"],
    ["20 days left: 30", waitlisted("2026-05-30", 1), TODAY, "2026-07-10"],
    ["earliest date has passed: 30", waitlisted("2026-01-10", 2), TODAY, "2026-07-10"],
    ["urgent, far away: capped at 14", urgent(waitlisted(TODAY, 9)), TODAY, "2026-06-24"],
    ["urgent, close: capped at 14", urgent(waitlisted("2026-05-30", 1)), TODAY, "2026-06-24"],
    ["Aug 31 + 6 months ends on leap day (182 days)", waitlisted("2027-08-31", 6), "2027-08-31", "2027-11-30"],
  ])("%s", check);
});

describe("planNextCheck: weekends", () => {
  it.each<PlanCase>([
    ["routine: Sunday moves to Monday", { ...awaiting, sentOn: "2026-06-07" }, "2026-06-07", "2026-06-22"],
    ["routine: Saturday stays", { ...awaiting, sentOn: "2026-06-06" }, "2026-06-06", "2026-06-20"],
    ["routine waitlist: Sunday moves to Monday", waitlisted(TODAY, 9), TODAY, "2026-10-26"],
    ["urgent: Saturday moves back to Friday", urgent(awaiting), TODAY, "2026-06-12"],
    ["urgent: Sunday moves back to Friday", urgent({ ...awaiting, sentOn: "2026-06-11" }), "2026-06-11", "2026-06-12"],
    ["urgent Saturday, and Friday is today: Monday", urgent(awaiting), "2026-06-12", "2026-06-15"],
    ["urgent Sunday, and Friday is today: Monday", urgent({ ...awaiting, sentOn: "2026-06-11" }), "2026-06-12", "2026-06-15"],
    ["urgent Sunday, and Friday is past: Monday", urgent({ ...awaiting, sentOn: "2026-06-11" }), "2026-06-13", "2026-06-15"],
  ])("%s", check);
});

describe("planNextCheck: booked", () => {
  it.each<PlanCase>([
    ["appointment + 14", booked("2026-06-20"), TODAY, "2026-07-04"],
    ["urgent is the same", urgent(booked("2026-06-17")), TODAY, "2026-07-01"],
    ["seen 3 weeks ago, only just learned: 14 days from today", booked("2026-05-20"), TODAY, "2026-06-24"],
    ["seen 4 days ago, only just learned: appointment + 14", booked("2026-06-06"), TODAY, "2026-06-20"],
    ["day 14 and no report: 14 more days", booked("2026-06-20"), "2026-07-04", "2026-07-18"],
    ["Sunday: routine moves to Monday", booked("2026-06-21"), TODAY, "2026-07-06"],
    ["Sunday: urgent moves to Friday", urgent(booked("2026-06-21")), TODAY, "2026-07-03"],
    ["visit: 7 days before it, when sooner", booked("2026-06-20", "2026-07-01"), TODAY, "2026-06-24"],
    ["visit far away: the 2-week rule wins", booked("2026-06-20", "2026-09-01"), TODAY, "2026-07-04"],
    ["visit soon after: the day after the appointment", booked("2026-06-18", "2026-06-23"), TODAY, "2026-06-19"],
    ["urgent, day after is a Sunday: not back to the appointment day", urgent(booked("2026-06-20", "2026-06-24")), TODAY, "2026-06-22"],
    ["visit within 7 days, report missing: next working day", booked("2026-06-20", "2026-07-02"), "2026-06-26", "2026-06-29"],
    ["visit before the appointment: ignored", booked("2026-06-20", "2026-06-15"), TODAY, "2026-07-04"],
    ["visit on the appointment day: ignored", booked("2026-06-20", "2026-06-20"), TODAY, "2026-07-04"],
    ["visit already past: ignored", booked("2026-06-20", "2026-07-01"), "2026-07-04", "2026-07-18"],
  ])("%s", check);
});

it("gives a reason for every open status, and names the visit date", () => {
  for (const r of [awaiting, confirmed, waitlisted(TODAY, 6), booked("2026-06-20")]) {
    expect(planNextCheck(r, TODAY).reason).toBeTruthy();
  }
  expect(planNextCheck(booked("2026-06-20", "2026-07-01"), TODAY).reason).toContain("2026-07-01");
});

it("on every day for two years: never a Sunday, urgent never a weekend and always within its limit", () => {
  for (let i = 0; i < 730; i++) {
    const today = addDays("2027-01-01", i);
    const cases: Array<[ReferralFacts, number]> = [
      [{ ...awaiting, sentOn: today }, 3],
      [confirmed, 7],
      [waitlisted(today, 9), 14],
      [waitlisted(today, 1), 14],
    ];
    for (const [referral, limit] of cases) {
      expect(dayOfWeek(planNextCheck(referral, today).nextCheckOn!)).not.toBe(0);
      const next = planNextCheck(urgent(referral), today).nextCheckOn!;
      expect([0, 6]).not.toContain(dayOfWeek(next));
      expect(daysBetween(today, next)).toBeGreaterThan(0);
      expect(daysBetween(today, next)).toBeLessThanOrEqual(limit);
    }
  }
});

// ---- Events ----

const state = (facts: ReferralFacts, nextCheckOn: string | null = TODAY): ReferralState => ({
  ...facts,
  nextCheckOn,
  nextCheckReason: nextCheckOn && "old reason",
});
const OPEN: Record<Exclude<Status, "closed">, ReferralState> = {
  awaiting_confirmation: state({ ...awaiting, sentOn: "2026-05-27" }),
  confirmed: state(confirmed),
  waitlisted: state(waitlisted("2026-01-10", 2)),
  booked: state(booked("2026-05-27")),
};
const EVENTS: ReferralEvent[] = [
  { type: "fax_received" },
  { type: "waitlist_given", minMonths: 6, maxMonths: 9 },
  { type: "appointment_booked", appointmentOn: "2026-06-20" },
  { type: "resent" },
  { type: "no_change" },
  { type: "no_answer" },
  { type: "report_received" },
  { type: "cancelled", reason: "Patient declined" },
  { type: "clinic_visit_set", clinicVisitOn: "2026-07-01" },
];
const [fax, waitlist, book, resent, noChange, noAnswer, report, cancel] = EVENTS;

function apply(referral: ReferralState, event: ReferralEvent, today = TODAY): ReferralState {
  const result = applyEvent(referral, event, today);
  if (!result.ok) throw new Error(`refused: ${result.code}`);
  return result.referral;
}
const codeOf = (referral: ReferralState, event: ReferralEvent) => {
  const result = applyEvent(referral, event, TODAY);
  return result.ok ? "accepted" : result.code;
};

describe("applyEvent: effect", () => {
  it.each<[ReferralEvent["type"], ReferralState, ReferralEvent, Partial<ReferralState>]>([
    ["fax_received", OPEN.awaiting_confirmation, fax, { status: "confirmed", nextCheckOn: "2026-07-10" }],
    ["waitlist_given", OPEN.confirmed, waitlist, {
      status: "waitlisted", waitlistToldOn: TODAY, waitlistMinMonths: 6, waitlistMaxMonths: 9, nextCheckOn: "2026-09-10",
    }],
    ["appointment_booked", OPEN.waitlisted, book, {
      status: "booked", appointmentOn: "2026-06-20", waitlistToldOn: null, waitlistMinMonths: null, waitlistMaxMonths: null, nextCheckOn: "2026-07-04",
    }],
    ["resent", OPEN.booked, resent, {
      status: "awaiting_confirmation", sentOn: TODAY, appointmentOn: null, nextCheckOn: "2026-06-24",
    }],
    ["no_change", OPEN.confirmed, noChange, { status: "confirmed", nextCheckOn: "2026-07-10" }],
    ["no_change", OPEN.waitlisted, noChange, { status: "waitlisted", waitlistToldOn: "2026-01-10", nextCheckOn: "2026-07-10" }],
    ["no_change", OPEN.booked, noChange, { status: "booked", nextCheckOn: "2026-06-24" }],
    ["report_received", OPEN.booked, report, { status: "closed", nextCheckOn: null, nextCheckReason: null }],
    ["cancelled", OPEN.waitlisted, cancel, { status: "closed", nextCheckOn: null, nextCheckReason: null }],
  ])("%s", (_type, before, event, expected) => {
    const copy = structuredClone(before);
    expect(apply(before, event)).toMatchObject(expected);
    expect(before).toEqual(copy); // the original is not changed
  });
});

describe("applyEvent: which events each status accepts", () => {
  const refused = new Set([
    "confirmed fax_received", "waitlisted fax_received", "booked fax_received", "awaiting_confirmation no_change",
  ]);
  for (const [status, referral] of Object.entries(OPEN)) {
    it.each(EVENTS.map((e) => [e.type, e] as const))(`${status}: %s`, (type, event) => {
      expect(codeOf(referral, event)).toBe(refused.has(`${status} ${type}`) ? "event_not_allowed" : "accepted");
    });
  }
  it.each(EVENTS.map((e) => [e.type, e] as const))("closed: %s is refused", (_type, event) => {
    expect(codeOf(state({ ...awaiting, status: "closed" }, null), event)).toBe("referral_closed");
  });
});

describe("applyEvent: no_answer comes back the next working day", () => {
  it.each([
    ["Wednesday", "2026-06-10", "2026-06-11"],
    ["Thursday", "2026-06-11", "2026-06-12"],
    ["Friday", "2026-06-12", "2026-06-15"],
    ["Saturday", "2026-06-13", "2026-06-15"],
    ["Sunday", "2026-06-14", "2026-06-15"],
  ])("%s", (_day, today, expected) => {
    for (const [status, referral] of Object.entries(OPEN)) {
      expect(apply(referral, noAnswer, today)).toMatchObject({ status, nextCheckOn: expected });
    }
  });
});

describe("applyEvent: bad input", () => {
  it.each<[string, ReferralEvent, string]>([
    ["appointment before the fax was sent", { type: "appointment_booked", appointmentOn: "2026-05-31" }, "appointment_before_fax"],
    ["appointment on the day it was sent", { type: "appointment_booked", appointmentOn: "2026-06-01" }, "accepted"],
    ["appointment yesterday", { type: "appointment_booked", appointmentOn: "2026-06-09" }, "accepted"],
    ["0 months", { type: "waitlist_given", minMonths: 0, maxMonths: 3 }, "invalid_waitlist"],
    ["min above max", { type: "waitlist_given", minMonths: 4, maxMonths: 3 }, "invalid_waitlist"],
    ["37 months", { type: "waitlist_given", minMonths: 1, maxMonths: 37 }, "invalid_waitlist"],
    ["part of a month", { type: "waitlist_given", minMonths: 1.5, maxMonths: 3 }, "invalid_waitlist"],
    ["1 to 36 months", { type: "waitlist_given", minMonths: 1, maxMonths: 36 }, "accepted"],
    ["min equals max", { type: "waitlist_given", minMonths: 3, maxMonths: 3 }, "accepted"],
    ["cancelled with a blank reason", { type: "cancelled", reason: "  " }, "reason_required"],
  ])("%s", (_label, event, expected) => {
    expect(codeOf({ ...OPEN.confirmed, sentOn: "2026-06-01" }, event)).toBe(expected);
  });
});

describe("applyEvent: clinic_visit_set", () => {
  const set = (clinicVisitOn: string | null): ReferralEvent => ({ type: "clinic_visit_set", clinicVisitOn });

  it("brings a booked referral's check forward", () => {
    const before = state(booked("2026-06-20"), "2026-07-04");
    expect(apply(before, set("2026-07-01"))).toMatchObject({ clinicVisitOn: "2026-07-01", nextCheckOn: "2026-06-24" });
  });

  it.each([["a far-away visit", "2026-09-01"], ["no visit", null]])(
    "does not postpone a check that is due today: %s",
    (_label, visit) => {
      expect(apply(OPEN.booked, set(visit))).toMatchObject({ clinicVisitOn: visit, nextCheckOn: TODAY, nextCheckReason: "old reason" });
    },
  );

  it.each(["awaiting_confirmation", "confirmed", "waitlisted"] as const)("only stores the date when %s", (status) => {
    expect(apply(OPEN[status], set("2026-07-01"))).toEqual({ ...OPEN[status], clinicVisitOn: "2026-07-01" });
  });
});
