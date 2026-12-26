import type { Pool, PoolClient } from "pg";
import type { CalendarDate } from "./dates";
import { withTransaction } from "./db";
import { HttpError } from "./errors";
import { fileNote, HistoryEvent } from "./note";
import { applyEvent, ReferralEvent, ReferralState, startReferral } from "./rules";
import { calendarDate, validationError } from "./validation";

export interface Office {
  id: number;
  name: string;
  phone: string;
  isFamilyDoctor: boolean;
}

export interface Referral extends ReferralState {
  id: number;
  patientName: string;
  reason: string;
  version: number;
  office: Office;
}

export interface ReferralDetail extends Referral {
  events: Array<HistoryEvent & { id: number }>;
  note: string;
}

export interface NewReferral {
  patientName: string;
  officeId: number;
  reason: string;
  isUrgent: boolean;
  sentOn: CalendarDate;
  clinicVisitOn: CalendarDate | null;
}

const SELECT_REFERRAL = `
  SELECT r.id, r.patient_name AS "patientName", r.reason, r.is_urgent AS "isUrgent", r.status,
         r.sent_on AS "sentOn", r.waitlist_told_on AS "waitlistToldOn",
         r.waitlist_min_months AS "waitlistMinMonths", r.waitlist_max_months AS "waitlistMaxMonths",
         r.appointment_on AS "appointmentOn", r.clinic_visit_on AS "clinicVisitOn",
         r.next_check_on AS "nextCheckOn", r.next_check_reason AS "nextCheckReason", r.version,
         json_build_object('id', o.id, 'name', o.name, 'phone', o.phone,
                           'isFamilyDoctor', o.is_family_doctor) AS office
  FROM referrals r JOIN offices o ON o.id = r.office_id`;

export async function listOffices(pool: Pool): Promise<Office[]> {
  const { rows } = await pool.query(
    `SELECT id, name, phone, is_family_doctor AS "isFamilyDoctor" FROM offices ORDER BY name`,
  );
  return rows;
}

export async function getReferral(db: Pool | PoolClient, id: number): Promise<ReferralDetail> {
  const { rows } = await db.query<Referral>(`${SELECT_REFERRAL} WHERE r.id = $1`, [id]);
  const referral = rows[0];
  if (!referral) throw new HttpError(404, "not_found", "Referral not found");

  const { rows: events } = await db.query(
    `SELECT id, type, details, happened_on AS "happenedOn" FROM referral_events WHERE referral_id = $1 ORDER BY id`,
    [id],
  );
  return { ...referral, events, note: fileNote({ ...referral, officeName: referral.office.name }, events) };
}

async function insertEvent(client: PoolClient, referralId: number, type: string, details: object, on: CalendarDate) {
  await client.query("INSERT INTO referral_events (referral_id, type, details, happened_on) VALUES ($1, $2, $3, $4)", [
    referralId,
    type,
    details,
    on,
  ]);
}

/** Must run inside a transaction: it writes the referral and its first event. */
export async function createReferralIn(client: PoolClient, input: NewReferral, today: CalendarDate) {
  const { rows: offices } = await client.query("SELECT is_family_doctor FROM offices WHERE id = $1", [input.officeId]);
  if (!offices[0]) throw validationError([{ field: "officeId", message: "Choose an office from the list" }]);

  const s = startReferral({ ...input, isReportOnly: offices[0].is_family_doctor }, today);
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO referrals (patient_name, office_id, reason, is_urgent, status, sent_on, clinic_visit_on,
                            next_check_on, next_check_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [input.patientName, input.officeId, input.reason, s.isUrgent, s.status, s.sentOn, s.clinicVisitOn, s.nextCheckOn, s.nextCheckReason],
  );
  await insertEvent(client, rows[0].id, "created", { sentOn: s.sentOn }, today);
  return getReferral(client, rows[0].id);
}

export function createReferral(pool: Pool, input: NewReferral, today: CalendarDate): Promise<ReferralDetail> {
  return withTransaction(pool, (client) => createReferralIn(client, input, today));
}

/** Must run inside a transaction. The row lock is held until it commits. */
export async function logEventIn(
  client: PoolClient,
  id: number,
  version: number,
  event: ReferralEvent,
  today: CalendarDate,
): Promise<ReferralDetail> {
  // FOR UPDATE makes a second request for this referral wait here until the
  // first one commits. It then reads the new version and is refused below.
  // OF r: lock only the referral, not the office other referrals share.
  const { rows } = await client.query<Referral>(`${SELECT_REFERRAL} WHERE r.id = $1 FOR UPDATE OF r`, [id]);
  const current = rows[0];
  if (!current) throw new HttpError(404, "not_found", "Referral not found");
  if (current.version !== version) {
    throw new HttpError(409, "stale_version", "Someone else just updated this referral. Refresh and try again.");
  }

  const result = applyEvent(current, event, today);
  if (!result.ok) throw new HttpError(422, result.code, result.message);
  const next = result.referral;

  const { type, ...details } = event;
  // Resending replaces sent_on, so keep the old date in the history.
  await insertEvent(client, id, type, type === "resent" ? { previousSentOn: current.sentOn } : details, today);
  await client.query(
    `UPDATE referrals SET status = $2, sent_on = $3, waitlist_told_on = $4, waitlist_min_months = $5,
            waitlist_max_months = $6, appointment_on = $7, clinic_visit_on = $8, next_check_on = $9,
            next_check_reason = $10, version = version + 1
     WHERE id = $1`,
    [
      id, next.status, next.sentOn, next.waitlistToldOn, next.waitlistMinMonths, next.waitlistMaxMonths,
      next.appointmentOn, next.clinicVisitOn, next.nextCheckOn, next.nextCheckReason,
    ],
  );
  return getReferral(client, id);
}

export function logEvent(pool: Pool, id: number, version: number, event: ReferralEvent, today: CalendarDate) {
  return withTransaction(pool, (client) => logEventIn(client, id, version, event, today));
}

export async function getWorklist(pool: Pool, today: CalendarDate) {
  const { rows } = await pool.query<Referral>(
    `${SELECT_REFERRAL}
     WHERE r.status <> 'closed' AND r.next_check_on <= $1
     ORDER BY r.is_urgent DESC, o.name, r.next_check_on, r.id`,
    [today],
  );
  const { rows: totals } = await pool.query<{ open: number }>(
    "SELECT count(*)::int AS open FROM referrals WHERE status <> 'closed'",
  );

  // A Map keeps insertion order. Urgent rows come first, so offices with an
  // urgent referral are listed first, and so are the urgent ones within each.
  const groups = new Map<number, { office: Office; referrals: Array<Omit<Referral, "office">> }>();
  for (const { office, ...referral } of rows) {
    if (!groups.has(office.id)) groups.set(office.id, { office, referrals: [] });
    groups.get(office.id)!.referrals.push(referral);
  }
  return {
    today,
    counts: { due: rows.length, urgent: rows.filter((r) => r.isUrgent).length, open: totals[0].open },
    offices: [...groups.values()],
  };
}

export type View = "waiting" | "closed";
const PAGE_SIZE = 20;

/**
 * One page of referrals. The cursor is the sort key of the last row seen, not
 * a page number, so logging events between pages doesn't shift every later row.
 */
export async function listReferrals(pool: Pool, view: View, search: string, cursor?: string) {
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;
  const where = [view === "closed" ? "r.status = 'closed'" : "r.status <> 'closed'"];

  if (search) {
    // % and _ are wildcards in LIKE. Escape them so they match themselves.
    where.push(`r.patient_name ILIKE ${param(`%${search.replace(/[\\%_]/g, "\\$&")}%`)}`);
  }
  if (cursor) {
    const match = /^(?:(\d{4}-\d{2}-\d{2})_)?(\d{1,9})$/.exec(cursor);
    const [, date, id] = match ?? [];
    if (!match || (view === "waiting") !== Boolean(date) || (date && !calendarDate.safeParse(date).success)) {
      throw validationError([{ field: "cursor", message: "Not a valid cursor" }]);
    }
    where.push(
      view === "closed" ? `r.id < ${param(id)}` : `(r.next_check_on, r.id) > (${param(date)}::date, ${param(id)}::int)`,
    );
  }

  const { rows } = await pool.query<Referral>(
    `${SELECT_REFERRAL} WHERE ${where.join(" AND ")}
     ORDER BY ${view === "closed" ? "r.id DESC" : "r.next_check_on, r.id"}
     LIMIT ${PAGE_SIZE + 1}`, // one extra row shows whether there is another page
    params,
  );
  const referrals = rows.slice(0, PAGE_SIZE);
  const last = referrals[referrals.length - 1];
  const more = rows.length > PAGE_SIZE;
  return { referrals, nextCursor: !more ? null : view === "closed" ? `${last.id}` : `${last.nextCheckOn}_${last.id}` };
}
