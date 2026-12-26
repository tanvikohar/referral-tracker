/** Everything the app knows about talking to the API. Components never call fetch themselves. */

export type Status = "awaiting_confirmation" | "confirmed" | "waitlisted" | "booked" | "closed";

export interface Office {
  id: number;
  name: string;
  phone: string;
  isFamilyDoctor: boolean;
}

/** Dates are "YYYY-MM-DD" strings, exactly as the API sends them. */
export interface Referral {
  id: number;
  patientName: string;
  reason: string;
  isUrgent: boolean;
  status: Status;
  nextCheckOn: string | null;
  nextCheckReason: string | null;
  version: number;
}

export interface ReferralDetail extends Referral {
  office: Office;
  events: Array<{ id: number; type: string; happenedOn: string }>;
  note: string;
}

export interface Worklist {
  today: string;
  counts: { due: number; urgent: number; open: number };
  offices: Array<{ office: Office; referrals: Referral[] }>;
}

export type NewEvent =
  | { type: "fax_received" | "resent" | "no_change" | "no_answer" | "report_received" }
  | { type: "waitlist_given"; minMonths: number; maxMonths: number }
  | { type: "appointment_booked"; appointmentOn: string }
  | { type: "cancelled"; reason: string }
  | { type: "clinic_visit_set"; clinicVisitOn: string | null };

export class ApiError extends Error {
  constructor(
    /** The HTTP status, or 0 if there was no usable answer. */
    public readonly status: number,
    message: string,
    /** For a form: field name to what is wrong with it. */
    public readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  let body: any;
  try {
    res = await fetch(path, init);
    body = await res.json();
  } catch {
    // No connection, or an answer that isn't JSON (such as a proxy's error page).
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  }
  // fetch only fails when there is no answer at all, so check for error statuses here.
  if (!res.ok) {
    const details: Array<{ field: string; message: string }> = body.error?.details ?? [];
    const message = details.map((d) => d.message).join(". ") || body.error?.message || "Something went wrong";
    throw new ApiError(res.status, message, Object.fromEntries(details.map((d) => [d.field, d.message])));
  }
  return body;
}

export const getWorklist = () => request<Worklist>("/api/worklist");

export const getReferral = (id: number) => request<ReferralDetail>(`/api/referrals/${id}`);

export type View = "waiting" | "closed";
export interface ReferralPage {
  referrals: Array<Referral & { office: Office }>;
  /** Pass this back to get the next page. null means there are no more. */
  nextCursor: string | null;
}

export function listReferrals(view: View, search: string, cursor: string | null) {
  // URLSearchParams escapes characters such as & and spaces in a name.
  const query = new URLSearchParams({ view, search });
  if (cursor) query.set("cursor", cursor);
  return request<ReferralPage>(`/api/referrals?${query}`);
}

export const getOffices = () => request<{ offices: Office[] }>("/api/offices");

const post = <T>(path: string, body: object) =>
  request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const logEvent = (id: number, version: number, event: NewEvent) =>
  post<ReferralDetail>(`/api/referrals/${id}/events`, { version, ...event });

/** Fields left out are filled in, or reported as missing, by the API. */
export interface NewReferral {
  patientName: string;
  officeId?: number;
  reason: string;
  isUrgent: boolean;
  sentOn?: string;
  clinicVisitOn?: string;
}

export const createReferral = (referral: NewReferral) => post<ReferralDetail>("/api/referrals", referral);
