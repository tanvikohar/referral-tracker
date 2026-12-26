import { addDays, CalendarDate, dayOfWeek, daysBetween } from "../src/dates";
import { applyEvent, ReferralEvent, ReferralState, startReferral } from "../src/rules";

/**
 * Does the app save work? Follows the same made-up referrals under three ways
 * of deciding when to check, and compares them. Run it with `npm run simulate`.
 */

const FIRST_DAY = "2026-01-05"; // a Monday
const WEEKS = 52;
const PER_WEEK = 10;

/** Chances are out of 1. Ranges are [lowest, highest] days, every day equally likely. */
export const ASSUMED = {
  urgent: 0.25,
  neverConfirms: 0.35,
  neverArrived: 0.8,
  dateStraightAway: { urgent: 0.5, routine: 0.1 },
  confirmDays: [7, 13],
  waitlistMonths: { urgent: [1, 3], routine: [9, 12] },
  noticeOfAppointmentDays: { urgent: [3, 14], routine: [14, 42] },
  reportDays: [4, 10],
} as const;

export const ASSUMPTIONS = [
  "From the front desk (rough estimates, not measured):",
  "- 35% of faxes are never confirmed. Of those, 80% never arrived and 20% arrived but were not attached to the patient's file.",
  "- 20% of patients get an appointment date straight away: 50% of urgent ones and 10% of routine ones.",
  "- 25% of referrals are urgent.",
  "- Offices that confirm by fax take 7 to 13 days (about 10). Reports arrive 4 to 10 days after the appointment (about a week).",
  "- Routine waitlists run 9 to 12 months.",
  "Guesses:",
  "- Urgent waitlists run 1 to 3 months.",
  "- Appointments are 14 to 42 days after the office sets the date (3 to 14 if urgent).",
  "- A fax that is sent again has the same chance of getting lost.",
  "- When asked, an office always answers, and says if it has the fax, how long the waitlist is, or the date.",
  "- Offices fax a date only if they have one straight away. For waitlisted patients we learn the date by asking.",
  "- Every report arrives, nobody cancels, and no patient has a visit booked at our clinic.",
  "How checks work:",
  "- 2 faxes go out each weekday. Each referral is followed until its report arrives.",
  "- Offices are closed on weekends, so a check that falls on a Saturday is made on Monday. Holidays are ignored.",
  "- The fixed schedules check every open referral on one day, a Monday, every 14 or 21 days.",
  "- Every referral checked counts as 1, whether it needs a phone call or only a look.",
];

/** A small random number generator. The same seed always gives the same numbers. */
function randomFrom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type FaxOutcome = "confirmed" | "never_arrived" | "not_attached";

/** What will really happen to one referral. Decided before any checking, so it is the same for every schedule. */
export interface Patient {
  sentOn: CalendarDate;
  isUrgent: boolean;
  /** One for each time the fax is sent. The last one is always confirmed. */
  faxes: FaxOutcome[];
  confirmDays: number;
  dateStraightAway: boolean;
  /** For a waitlist: what the office says, and the days until it really sets a date. */
  waitlistMonths: readonly [number, number];
  waitDays: number;
  noticeDays: number;
  reportDays: number;
}

export function makePatients(seed: number): Patient[] {
  const random = randomFrom(seed);
  const between = ([low, high]: readonly [number, number]) => low + Math.floor(random() * (high - low + 1));
  const patients: Patient[] = [];
  for (let i = 0; i < WEEKS * PER_WEEK; i++) {
    const weekday = Math.floor((i % PER_WEEK) / 2);
    const isUrgent = random() < ASSUMED.urgent;
    const speed = isUrgent ? "urgent" : "routine";
    const faxes: FaxOutcome[] = [];
    while (random() < ASSUMED.neverConfirms) {
      faxes.push(random() < ASSUMED.neverArrived ? "never_arrived" : "not_attached");
      if (faxes[faxes.length - 1] === "not_attached") break; // the office has it, so it is never sent again
    }
    if (faxes[faxes.length - 1] !== "not_attached") faxes.push("confirmed");
    const months = ASSUMED.waitlistMonths[speed];
    patients.push({
      sentOn: addDays(FIRST_DAY, Math.floor(i / PER_WEEK) * 7 + weekday),
      isUrgent,
      faxes,
      confirmDays: between(ASSUMED.confirmDays),
      dateStraightAway: random() < ASSUMED.dateStraightAway[speed],
      waitlistMonths: months,
      waitDays: between([months[0] * 30, months[1] * 30]),
      noticeDays: between(ASSUMED.noticeOfAppointmentDays[speed]),
      reportDays: between(ASSUMED.reportDays),
    });
  }
  return patients;
}

// Date arithmetic is the slow part, so work out the calendar once: the year
// the faxes are sent, plus five more for the last ones to finish.
const CALENDAR = Array.from({ length: 6 * 365 }, (_, i) => {
  const date = addDays(FIRST_DAY, i);
  return { date, isWeekend: dayOfWeek(date) === 0 || dayOfWeek(date) === 6 };
});
const DAY_NUMBER = new Map(CALENDAR.map((day, i) => [day.date, i]));

export interface Schedule {
  name: string;
  /** `dayNumber` counts from the first Monday, which is 0. */
  isDue: (referral: ReferralState, date: CalendarDate, dayNumber: number) => boolean;
}

const everyDays = (days: number): Schedule => ({
  name: `Everything every ${days} days`,
  isDue: (_referral, _date, dayNumber) => dayNumber % days === 0,
});
export const SCHEDULES: Schedule[] = [
  { name: "The app", isDue: (referral, day) => referral.nextCheckOn !== null && referral.nextCheckOn <= day },
  everyDays(14),
  everyDays(21),
];

export interface Outcome {
  isUrgent: boolean;
  checks: number;
  /** For each lost or unattached fax: days from sending it until a check found out. */
  daysToNoticeFax: number[];
  /** For a waitlisted patient: days from the office setting a date until we knew. null if we never asked in time. */
  daysToLearnDate: number | null;
  /** We had not learned about the appointment by the day it took place. */
  learnedTooLate: boolean;
}

/** Follows one referral day by day until its report arrives. */
export function follow(patient: Patient, schedule: Schedule): Outcome {
  let referral = startReferral({ isUrgent: patient.isUrgent, sentOn: patient.sentOn, clinicVisitOn: null, isReportOnly: false }, patient.sentOn);
  const outcome: Outcome = { isUrgent: patient.isUrgent, checks: 0, daysToNoticeFax: [], daysToLearnDate: null, learnedTooLate: false };
  let sends = 1;
  /** The day the office really has the fax. Until then nothing moves forward. */
  let receivedOn: CalendarDate | null = null;
  let confirmsOn: CalendarDate | null = null;
  let dateSetOn: CalendarDate | null = null;
  let appointmentOn: CalendarDate | null = null;
  let reportOn: CalendarDate | null = null;
  const officeHasFax = (on: CalendarDate) => {
    receivedOn = on;
    confirmsOn = addDays(on, patient.confirmDays);
    dateSetOn = patient.dateStraightAway ? confirmsOn : addDays(on, patient.waitDays);
    appointmentOn = addDays(dateSetOn, patient.noticeDays);
    reportOn = addDays(appointmentOn, patient.reportDays);
  };
  if (patient.faxes[0] === "confirmed") officeHasFax(patient.sentOn);

  for (let n = DAY_NUMBER.get(patient.sentOn)! + 1; ; n++) {
    const { date: day, isWeekend } = CALENDAR[n];
    // The same function the API uses, so these are the real rules.
    const log = (event: ReferralEvent) => {
      const result = applyEvent(referral, event, day);
      if (!result.ok) throw new Error(`${event.type} refused on ${day}: ${result.code}`);
      referral = result.referral;
    };

    // 1. What arrives without us asking.
    if (day === reportOn) {
      if (referral.status !== "booked") outcome.learnedTooLate = true;
      log({ type: "report_received" });
      return outcome;
    }
    if (day === confirmsOn) {
      if (patient.dateStraightAway) log({ type: "appointment_booked", appointmentOn: appointmentOn! });
      else if (referral.status === "awaiting_confirmation") log({ type: "fax_received" });
    }

    // 2. Checking. Offices are closed at weekends, so nothing can be asked then.
    if (isWeekend || !schedule.isDue(referral, day, n)) continue;
    outcome.checks++;

    if (receivedOn === null) {
      outcome.daysToNoticeFax.push(daysBetween(referral.sentOn, day));
      if (patient.faxes[sends - 1] === "not_attached") {
        officeHasFax(day);
        log({ type: "fax_received" });
      } else {
        log({ type: "resent" });
        if (patient.faxes[sends++] === "confirmed") officeHasFax(day);
      }
    } else if (referral.status === "booked") {
      log({ type: "no_change" }); // the report is not here yet
    } else if (dateSetOn! <= day) {
      if (appointmentOn! >= day) {
        outcome.daysToLearnDate = daysBetween(dateSetOn!, day);
        log({ type: "appointment_booked", appointmentOn: appointmentOn! });
      } else {
        // Already seen. The app has no way to log a past appointment, so it
        // stays on the waitlist until the report arrives.
        outcome.learnedTooLate = true;
        log(referral.status === "awaiting_confirmation" ? { type: "fax_received" } : { type: "no_change" });
      }
    } else if (patient.dateStraightAway) {
      log(referral.status === "awaiting_confirmation" ? { type: "fax_received" } : { type: "no_change" });
    } else if (referral.status === "waitlisted") {
      log({ type: "no_change" });
    } else {
      log({ type: "waitlist_given", minMonths: patient.waitlistMonths[0], maxMonths: patient.waitlistMonths[1] });
    }
  }
}

const average = (numbers: number[]) => numbers.reduce((sum, n) => sum + n, 0) / numbers.length;

export function measure(patients: Patient[], schedule: Schedule) {
  const all = patients.map((p) => follow(p, schedule));
  const faxDays = (urgent: boolean) => average(all.filter((o) => o.isUrgent === urgent).flatMap((o) => o.daysToNoticeFax));
  return {
    name: schedule.name,
    checks: all.reduce((sum, o) => sum + o.checks, 0),
    checksPerReferral: average(all.map((o) => o.checks)),
    urgentFaxDays: faxDays(true),
    routineFaxDays: faxDays(false),
    allFaxDays: average(all.flatMap((o) => o.daysToNoticeFax)),
    dateDays: average(all.flatMap((o) => o.daysToLearnDate ?? [])),
    tooLate: all.filter((o) => o.learnedTooLate).length,
    urgentTooLate: all.filter((o) => o.learnedTooLate && o.isUrgent).length,
    waitlisted: patients.filter((p) => !p.dateStraightAway).length,
    urgentWaitlisted: patients.filter((p) => !p.dateStraightAway && p.isUrgent).length,
  };
}

export const SEED = 1;

export function resultsTable(seed: number): string {
  const results = SCHEDULES.map((s) => measure(makePatients(seed), s));
  const row = (label: string, value: (r: (typeof results)[number]) => string | number) =>
    `| ${[label, ...results.map(value)].join(" | ")} |`;
  return [
    row("", (r) => r.name),
    `|---|${"---:|".repeat(results.length)}`,
    row("Checks, all referrals", (r) => r.checks.toLocaleString("en-CA")),
    row("Checks per referral", (r) => r.checksPerReferral.toFixed(1)),
    row("Days until an unconfirmed fax was noticed", (r) => r.allFaxDays.toFixed(1)),
    row("- urgent", (r) => r.urgentFaxDays.toFixed(1)),
    row("- routine", (r) => r.routineFaxDays.toFixed(1)),
    row("Days until we learned a waitlisted patient's date, if before the appointment", (r) => r.dateDays.toFixed(1)),
    row("Waitlisted patients seen before we knew the date", (r) => `${r.tooLate} of ${r.waitlisted}`),
    row("- urgent", (r) => `${r.urgentTooLate} of ${r.urgentWaitlisted}`),
  ].join("\n");
}

if (require.main === module) {
  console.log(`${WEEKS * PER_WEEK} made-up referrals, seed ${SEED}\n\n${resultsTable(SEED)}\n\nAssumptions\n${ASSUMPTIONS.join("\n")}`);

  // One seed could be lucky, so show how far the main numbers move with others.
  console.log("\nLowest to highest over 20 other seeds");
  for (const schedule of SCHEDULES) {
    const runs = Array.from({ length: 20 }, (_, i) => measure(makePatients(SEED + 1 + i), schedule));
    const range = (pick: (r: (typeof runs)[number]) => number, digits: number) => {
      const values = runs.map(pick);
      return `${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)}`;
    };
    console.log(
      `- ${schedule.name}: ${range((r) => r.checks, 0)} checks, fax noticed in ${range((r) => r.allFaxDays, 1)} days, ` +
        `date learned in ${range((r) => r.dateDays, 1)} days, ${range((r) => r.tooLate, 0)} seen before we knew`,
    );
  }
}
