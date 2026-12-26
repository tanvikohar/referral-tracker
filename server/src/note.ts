import type { CalendarDate } from "./dates";

interface NoteInput {
  officeName: string;
  reason: string;
  isUrgent: boolean;
  status: string;
  nextCheckOn: CalendarDate | null;
  nextCheckReason: string | null;
}

export interface HistoryEvent {
  type: string;
  details: Record<string, unknown>;
  happenedOn: CalendarDate;
}

function describe({ type, details: d }: HistoryEvent): string {
  switch (type) {
    case "created":
      return `Referral recorded, fax sent ${d.sentOn}`;
    case "fax_received":
      return "Office confirmed they received the fax";
    case "waitlist_given":
      return `Waitlist: ${d.minMonths} to ${d.maxMonths} months`;
    case "appointment_booked":
      return `Appointment booked for ${d.appointmentOn}`;
    case "resent":
      return "Office did not have the fax, sent again";
    case "no_change":
      return "Checked, no change";
    case "no_answer":
      return "Called, no answer";
    case "report_received":
      return "Report received";
    case "cancelled":
      return `Cancelled: ${d.reason}`;
    case "clinic_visit_set":
      return d.clinicVisitOn ? `Patient's visit here is on ${d.clinicVisitOn}` : "Patient's visit here was removed";
    default:
      return type;
  }
}

/** Plain text the front desk can copy into the patient's file. */
export function fileNote(referral: NoteInput, events: HistoryEvent[]): string {
  return [
    `${referral.isUrgent ? "URGENT referral" : "Referral"} to ${referral.officeName}: ${referral.reason}`,
    ...events.map((e) => `${e.happenedOn}  ${describe(e)}`),
    referral.nextCheckOn ? `Next check ${referral.nextCheckOn}: ${referral.nextCheckReason}` : "Closed, no more checks",
  ].join("\n");
}
