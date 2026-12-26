import { FormEvent, ReactNode, useState } from "react";
import type { NewEvent } from "./api";
import { EVENT_LABELS } from "./labels";

type EventType = NewEvent["type"];

const TYPES: EventType[] = [
  "fax_received", "waitlist_given", "appointment_booked", "report_received", "no_answer",
  "no_change", "resent", "clinic_visit_set", "cancelled",
];

/** Events that need an answer or a second look first. The others are saved with one click. */
const FORMS: Partial<Record<EventType, { fields: ReactNode; read: (form: FormData) => NewEvent }>> = {
  waitlist_given: {
    fields: (
      <>
        <label>From (months) <input name="min" type="number" min="1" max="36" required autoFocus /></label>
        <label>To (months) <input name="max" type="number" min="1" max="36" required /></label>
      </>
    ),
    read: (f) => ({ type: "waitlist_given", minMonths: Number(f.get("min")), maxMonths: Number(f.get("max")) }),
  },
  appointment_booked: {
    fields: <label>Appointment date <input name="date" type="date" required autoFocus /></label>,
    read: (f) => ({ type: "appointment_booked", appointmentOn: String(f.get("date")) }),
  },
  report_received: {
    fields: <p>This closes the referral. It can't be reopened.</p>,
    read: () => ({ type: "report_received" }),
  },
  clinic_visit_set: {
    fields: <label>Visit date (leave empty for no visit) <input name="date" type="date" autoFocus /></label>,
    read: (f) => ({ type: "clinic_visit_set", clinicVisitOn: String(f.get("date")) || null }),
  },
  cancelled: {
    fields: <label>Why? This closes the referral. <input name="reason" maxLength={500} required autoFocus /></label>,
    read: (f) => ({ type: "cancelled", reason: String(f.get("reason")) }),
  },
};

export function EventButtons({ disabled, onLog }: { disabled: boolean; onLog: (event: NewEvent) => void }) {
  // Which event's form is showing, if any.
  const [chosen, setChosen] = useState<EventType | null>(null);
  const form = chosen && FORMS[chosen];

  if (chosen && form) {
    const submit = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault(); // stop the browser from reloading the page
      onLog(form.read(new FormData(e.currentTarget)));
    };
    return (
      <form onSubmit={submit} aria-label={EVENT_LABELS[chosen]}>
        <strong>{EVENT_LABELS[chosen]}</strong>
        {form.fields}
        <button type="submit" disabled={disabled}>Save</button>
        <button type="button" disabled={disabled} onClick={() => setChosen(null)}>Back</button>
      </form>
    );
  }

  return (
    <div className="events">
      {TYPES.map((type) => (
        <button
          key={type}
          disabled={disabled}
          onClick={() => (FORMS[type] ? setChosen(type) : onLog({ type } as NewEvent))}
        >
          {EVENT_LABELS[type]}
        </button>
      ))}
    </div>
  );
}
