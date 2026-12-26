import { Router } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import type { CalendarDate } from "../dates";
import { createReferral, getReferral, getWorklist, listOffices, listReferrals, logEvent } from "../referrals";
import { calendarDate, id, idParam, parse, text, validationError } from "../validation";

const newReferral = z.strictObject({
  patientName: text(200),
  officeId: id,
  reason: text(500),
  isUrgent: z.boolean().default(false),
  sentOn: calendarDate.optional(),
  clinicVisitOn: calendarDate.nullable().default(null),
});

// Checks only the shape. Whether an event makes sense is up to rules.ts.
const version = z.number("Required").int();
const newEvent = z.discriminatedUnion(
  "type",
  [
    z.strictObject({ version, type: z.literal("fax_received") }),
    z.strictObject({ version, type: z.literal("waitlist_given"), minMonths: z.number("Required"), maxMonths: z.number("Required") }),
    z.strictObject({ version, type: z.literal("appointment_booked"), appointmentOn: calendarDate }),
    z.strictObject({ version, type: z.literal("resent") }),
    z.strictObject({ version, type: z.literal("no_change") }),
    z.strictObject({ version, type: z.literal("no_answer") }),
    z.strictObject({ version, type: z.literal("report_received") }),
    z.strictObject({ version, type: z.literal("cancelled"), reason: text(500) }),
    z.strictObject({ version, type: z.literal("clinic_visit_set"), clinicVisitOn: calendarDate.nullable() }),
  ],
  "Unknown event type",
);

const listQuery = z.object({
  view: z.enum(["waiting", "closed"], "Must be waiting or closed").default("waiting"),
  search: z.string().trim().max(200).refine((s) => !s.includes("\0"), "Contains an invalid character").default(""),
  cursor: z.string().optional(),
});

/** `today` is a function, so each request asks for the date and tests can fix it. */
export function referralsRouter(pool: Pool, today: () => CalendarDate): Router {
  const router = Router();

  router.get("/worklist", async (_req, res) => {
    res.json(await getWorklist(pool, today()));
  });

  router.get("/offices", async (_req, res) => {
    res.json({ offices: await listOffices(pool) });
  });

  router.get("/referrals", async (req, res) => {
    const { view, search, cursor } = parse(listQuery, req.query);
    res.json(await listReferrals(pool, view, search, cursor));
  });

  router.get("/referrals/:id", async (req, res) => {
    res.json(await getReferral(pool, parse(idParam, req.params.id)));
  });

  router.post("/referrals", async (req, res) => {
    const body = parse(newReferral, req.body);
    const now = today();
    const sentOn = body.sentOn ?? now;
    if (sentOn > now) throw validationError([{ field: "sentOn", message: "Can't be in the future" }]);
    res.status(201).json(await createReferral(pool, { ...body, sentOn }, now));
  });

  router.post("/referrals/:id/events", async (req, res) => {
    const referralId = parse(idParam, req.params.id);
    const { version, ...event } = parse(newEvent, req.body);
    res.status(201).json(await logEvent(pool, referralId, version, event, today()));
  });

  return router;
}
