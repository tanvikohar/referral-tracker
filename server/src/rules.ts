import { addDays, addMonths, CalendarDate, dayOfWeek, daysBetween } from "./dates";

/**
 * The follow-up rules from PLAN.md. Pure functions: no database, no HTTP and
 * no clock. The caller passes in `today`, so every rule can be tested on any date.
 */

export type Status = "awaiting_confirmation" | "confirmed" | "waitlisted" | "booked" | "closed";

/** The parts of a referral that decide when to check it next. */
export interface ReferralFacts {
  status: Status;
  isUrgent: boolean;
  sentOn: CalendarDate;
  waitlistToldOn: CalendarDate | null;
  waitlistMinMonths: number | null;
  waitlistMaxMonths: number | null;
  /** The appointment with the specialist. */
  appointmentOn: CalendarDate | null;
  /** The patient's next visit at our own clinic. */
  clinicVisitOn: CalendarDate | null;
}

export interface NextCheck {
  nextCheckOn: CalendarDate | null;
  reason: string | null;
}

export interface ReferralState extends ReferralFacts {
  nextCheckOn: CalendarDate | null;
  nextCheckReason: string | null;
}

// The urgent numbers are placeholders until an optometrist confirms them.
const CONFIRMATION_DAYS = { routine: 14, urgent: 3 };
const CONFIRMED_DAYS = { routine: 30, urgent: 7 };
const WAITLIST_DAYS = 30;
const WAITLIST_HALVING_ABOVE_DAYS = 60;
const WAITLIST_URGENT_MAX_DAYS = 14;
const REPORT_DAYS = 14;
const DAYS_BEFORE_CLINIC_VISIT = 7;
const WAITLIST_MAX_MONTHS = 36;

const SUNDAY = 0;
const SATURDAY = 6;

/**
 * The clinic is closed only on Sunday, so a routine check on a Sunday moves on
 * to Monday. Specialist offices are closed all weekend, and an urgent check
 * can't wait for them, so it moves back to Friday. If Friday is not after
 * `after` (normally today), it moves to Monday instead.
 */
function moveOffWeekend(date: CalendarDate, isUrgent: boolean, after: CalendarDate): CalendarDate {
  const day = dayOfWeek(date);
  if (day !== SUNDAY && !(isUrgent && day === SATURDAY)) return date;
  const friday = addDays(date, day === SUNDAY ? -2 : -1);
  return isUrgent && friday > after ? friday : addDays(friday, 3);
}

/** The next day specialist offices are open: Monday to Friday. */
function nextWorkingDay(today: CalendarDate): CalendarDate {
  let day = addDays(today, 1);
  while (dayOfWeek(day) === SATURDAY || dayOfWeek(day) === SUNDAY) day = addDays(day, 1);
  return day;
}

/** For a column that must be filled in for this status. Missing means a bug, so fail loudly. */
function required<T>(value: T | null, name: string, status: Status): T {
  if (value === null) throw new Error(`A ${status} referral must have ${name}`);
  return value;
}

/** Decides when to look at a referral next, and why. */
export function planNextCheck(referral: ReferralFacts, today: CalendarDate): NextCheck {
  const { status, isUrgent } = referral;
  const speed = isUrgent ? "urgent" : "routine";

  switch (status) {
    case "awaiting_confirmation":
      return {
        nextCheckOn: moveOffWeekend(addDays(referral.sentOn, CONFIRMATION_DAYS[speed]), isUrgent, today),
        reason: "Check that the office received the fax",
      };

    case "confirmed":
      return {
        nextCheckOn: moveOffWeekend(addDays(today, CONFIRMED_DAYS[speed]), isUrgent, today),
        reason: "Fax received, no date yet: ask about an appointment",
      };

    case "waitlisted": {
      const toldOn = required(referral.waitlistToldOn, "waitlistToldOn", status);
      const minMonths = required(referral.waitlistMinMonths, "waitlistMinMonths", status);
      const left = daysBetween(today, addMonths(toldOn, minMonths));
      // Far from the earliest date, checking often is wasted work. Halving the
      // time left makes checks more frequent as that date gets closer.
      let days = left > WAITLIST_HALVING_ABOVE_DAYS ? Math.round(left / 2) : WAITLIST_DAYS;
      if (isUrgent) days = Math.min(days, WAITLIST_URGENT_MAX_DAYS);
      return {
        nextCheckOn: moveOffWeekend(addDays(today, days), isUrgent, today),
        reason: "On the waitlist: ask if there is an appointment date",
      };
    }

    case "booked":
      return planReportCheck(referral, required(referral.appointmentOn, "appointmentOn", status), today);

    case "closed":
      return { nextCheckOn: null, reason: null };
  }
}

/** Booked: look for the specialist's report, in time for the patient's visit here if there is one. */
function planReportCheck(referral: ReferralFacts, appointmentOn: CalendarDate, today: CalendarDate): NextCheck {
  // Never look for a report on or before the day of the appointment.
  const after = appointmentOn > today ? appointmentOn : today;

  // First check 14 days after the appointment; once that has passed, every 14 days.
  const firstCheck = addDays(appointmentOn, REPORT_DAYS);
  const regular: NextCheck = {
    nextCheckOn: moveOffWeekend(
      firstCheck > today ? firstCheck : addDays(today, REPORT_DAYS),
      referral.isUrgent,
      after,
    ),
    reason: "Look for the specialist's report",
  };

  const visitOn = referral.clinicVisitOn;
  if (visitOn === null || visitOn <= appointmentOn || visitOn < today) return regular;

  const weekBefore = addDays(visitOn, -DAYS_BEFORE_CLINIC_VISIT);
  const dayAfter = addDays(appointmentOn, 1);
  const chaseOn = weekBefore > dayAfter ? weekBefore : dayAfter;
  const beforeVisit =
    chaseOn > today ? moveOffWeekend(chaseOn, referral.isUrgent, after) : nextWorkingDay(today);

  if (beforeVisit >= regular.nextCheckOn!) return regular;
  return { nextCheckOn: beforeVisit, reason: `Get the specialist's report before the patient's visit on ${visitOn}` };
}

/** A new referral. Report-only faxes to family doctors start closed: no reply is expected. */
export function startReferral(
  input: { isUrgent: boolean; sentOn: CalendarDate; clinicVisitOn: CalendarDate | null; isReportOnly: boolean },
  today: CalendarDate,
): ReferralState {
  const facts: ReferralFacts = {
    status: input.isReportOnly ? "closed" : "awaiting_confirmation",
    isUrgent: input.isUrgent,
    sentOn: input.sentOn,
    waitlistToldOn: null,
    waitlistMinMonths: null,
    waitlistMaxMonths: null,
    appointmentOn: null,
    clinicVisitOn: input.clinicVisitOn,
  };
  const { nextCheckOn, reason } = planNextCheck(facts, today);
  return { ...facts, nextCheckOn, nextCheckReason: reason };
}

export type ReferralEvent =
  | { type: "fax_received" }
  | { type: "waitlist_given"; minMonths: number; maxMonths: number }
  | { type: "appointment_booked"; appointmentOn: CalendarDate }
  | { type: "resent" }
  | { type: "no_change" }
  | { type: "no_answer" }
  | { type: "report_received" }
  | { type: "cancelled"; reason: string }
  | { type: "clinic_visit_set"; clinicVisitOn: CalendarDate | null };

export type EventResult =
  | { ok: true; referral: ReferralState }
  | { ok: false; code: string; message: string };

const refuse = (code: string, message: string): EventResult => ({ ok: false, code, message });

/** Applies something the front desk logged. Returns a new state, or why the event is refused. */
export function applyEvent(referral: ReferralState, event: ReferralEvent, today: CalendarDate): EventResult {
  if (referral.status === "closed") {
    return refuse("referral_closed", "This referral is closed, so nothing more can be logged on it");
  }

  const replan = (changes: Partial<ReferralFacts>): EventResult => {
    const updated = { ...referral, ...changes };
    const { nextCheckOn, reason } = planNextCheck(updated, today);
    return { ok: true, referral: { ...updated, nextCheckOn, nextCheckReason: reason } };
  };
  // Facts from an earlier stage that stop being true when the status changes.
  const noWaitlist = { waitlistToldOn: null, waitlistMinMonths: null, waitlistMaxMonths: null };

  switch (event.type) {
    case "fax_received":
      if (referral.status !== "awaiting_confirmation") {
        return refuse("event_not_allowed", "The office has already confirmed this referral");
      }
      return replan({ status: "confirmed" });

    case "waitlist_given": {
      const { minMonths, maxMonths } = event;
      const whole = Number.isInteger(minMonths) && Number.isInteger(maxMonths);
      if (!whole || minMonths < 1 || minMonths > maxMonths || maxMonths > WAITLIST_MAX_MONTHS) {
        return refuse("invalid_waitlist", `Months must be whole numbers from 1 to ${WAITLIST_MAX_MONTHS}, lower first`);
      }
      return replan({
        status: "waitlisted",
        waitlistToldOn: today,
        waitlistMinMonths: minMonths,
        waitlistMaxMonths: maxMonths,
        appointmentOn: null,
      });
    }

    case "appointment_booked":
      // It may be in the past: offices often tell the patient, not us. Before the
      // fax was sent is more likely a typo, such as last year's date in January.
      if (event.appointmentOn < referral.sentOn) {
        return refuse("appointment_before_fax", `The appointment can't be before the fax was sent (${referral.sentOn})`);
      }
      return replan({ status: "booked", appointmentOn: event.appointmentOn, ...noWaitlist });

    case "resent":
      return replan({ status: "awaiting_confirmation", sentOn: today, appointmentOn: null, ...noWaitlist });

    case "no_change":
      if (referral.status === "awaiting_confirmation") {
        return refuse("event_not_allowed", "The office has not confirmed the fax yet: log fax received, resent or no answer");
      }
      return replan({});

    case "no_answer":
      return {
        ok: true,
        referral: { ...referral, nextCheckOn: nextWorkingDay(today), nextCheckReason: "No answer last time: try again" },
      };

    case "report_received":
      return replan({ status: "closed" });

    case "cancelled":
      if (event.reason.trim() === "") return refuse("reason_required", "Say why the referral was cancelled");
      return replan({ status: "closed" });

    case "clinic_visit_set": {
      const updated = { ...referral, clinicVisitOn: event.clinicVisitOn };
      if (referral.status !== "booked") return { ok: true, referral: updated };
      // Setting a date isn't chasing the report, so it must not postpone a check that is already due.
      const { nextCheckOn, reason } = planNextCheck(updated, today);
      const sooner = referral.nextCheckOn === null || nextCheckOn! < referral.nextCheckOn;
      return { ok: true, referral: sooner ? { ...updated, nextCheckOn, nextCheckReason: reason } : updated };
    }
  }
}
