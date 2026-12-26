import type { Referral, Status } from "./api";

export const STATUS_LABELS: Record<Status, string> = {
  awaiting_confirmation: "Awaiting confirmation",
  confirmed: "Fax confirmed",
  waitlisted: "On waitlist",
  booked: "Booked",
  closed: "Closed",
};

export const EVENT_LABELS: Record<string, string> = {
  created: "Referral recorded",
  fax_received: "Fax received",
  waitlist_given: "Waitlist given",
  appointment_booked: "Appointment booked",
  resent: "Fax sent again",
  no_change: "No change",
  no_answer: "No answer",
  report_received: "Report received",
  cancelled: "Cancelled",
  clinic_visit_set: "Visit at our clinic",
};

const dateFormat = new Intl.DateTimeFormat("en-CA", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  // The string has no time zone. Reading it and showing it in the same one
  // (UTC) means the day can't shift, whatever the computer is set to.
  timeZone: "UTC",
});

export const formatDate = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));

export const savedMessage = ({ patientName, nextCheckOn }: Referral) =>
  nextCheckOn ? `Saved. ${patientName}: next check ${formatDate(nextCheckOn)}.` : `Saved. ${patientName} is closed.`;
