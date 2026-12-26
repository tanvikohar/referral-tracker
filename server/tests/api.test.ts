import type { Pool } from "pg";
import request from "supertest";
import { createApp } from "../src/app";
import { createPool } from "../src/db";
import { TEST_DATABASE_URL, truncateAll } from "./testDb";

let pool: Pool;
let today: string;
let retina: number;
let cornea: number;
let family: number;
const api = () => request(createApp(pool, { today: () => today }));

beforeAll(() => { pool = createPool(TEST_DATABASE_URL); });
afterAll(() => pool.end());
beforeEach(async () => {
  today = "2026-06-10"; // a Wednesday
  await truncateAll(pool);
  const { rows } = await pool.query(
    `INSERT INTO offices (name, phone, is_family_doctor) VALUES
     ('Sample Retina', '780-555-0101', false), ('Example Cornea', '780-555-0102', false), ('Pretend Family', '780-555-0103', true)
     RETURNING id`,
  );
  [retina, cornea, family] = rows.map((r) => r.id);
});

async function create(fields: object = {}) {
  const res = await api().post("/api/referrals").send({ patientName: "Avery Testerly", officeId: retina, reason: "Floaters", ...fields });
  expect(res.status).toBe(201);
  return res.body;
}
const log = (id: number, body: object) => api().post(`/api/referrals/${id}/events`).send(body);
const eventCount = async (id: number) =>
  (await pool.query("SELECT 1 FROM referral_events WHERE referral_id = $1", [id])).rowCount;

describe("POST /api/referrals", () => {
  it("creates a referral with a next check and a first history entry", async () => {
    const body = await create({ patientName: "  Avery Testerly ", sentOn: "2026-06-08", clinicVisitOn: "2026-09-01" });
    expect(body).toMatchObject({
      patientName: "Avery Testerly", status: "awaiting_confirmation", isUrgent: false, version: 1,
      sentOn: "2026-06-08", clinicVisitOn: "2026-09-01", nextCheckOn: "2026-06-22", office: { id: retina, name: "Sample Retina" },
    });
    expect(body.events).toMatchObject([{ type: "created", details: { sentOn: "2026-06-08" }, happenedOn: "2026-06-10" }]);
  });

  it("starts a report-only fax to a family doctor as closed", async () => {
    expect(await create({ officeId: family })).toMatchObject({ status: "closed", nextCheckOn: null });
  });

  it.each([
    ["blank name", { patientName: "  " }, "patientName"],
    ["missing reason", { reason: undefined }, "reason"],
    ["unknown office", { officeId: 999 }, "officeId"],
    ["impossible date", { sentOn: "2026-02-30" }, "sentOn"],
    ["future sent date", { sentOn: "2026-06-11" }, "sentOn"],
    ["mistyped year", { clinicVisitOn: "0206-07-01" }, "clinicVisitOn"],
    ["NUL character", { reason: "a\0b" }, "reason"],
  ])("refuses %s and names the field", async (_label, fields, field) => {
    const res = await api().post("/api/referrals").send({ patientName: "A", officeId: retina, reason: "B", ...fields });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: "validation_error", details: [{ field, message: expect.any(String) }] });
    expect((await pool.query("SELECT 1 FROM referrals")).rowCount).toBe(0);
  });
});

describe("POST /api/referrals/:id/events", () => {
  it("walks a referral from fax to report", async () => {
    const { id } = await create();
    const steps: Array<[string, object, object]> = [
      ["2026-06-15", { type: "fax_received" }, { status: "confirmed", nextCheckOn: "2026-07-15" }],
      ["2026-07-15", { type: "waitlist_given", minMonths: 6, maxMonths: 9 }, { status: "waitlisted", nextCheckOn: "2026-10-15" }],
      ["2026-10-15", { type: "appointment_booked", appointmentOn: "2026-11-02" }, { status: "booked", waitlistToldOn: null, nextCheckOn: "2026-11-16" }],
      ["2026-10-20", { type: "clinic_visit_set", clinicVisitOn: "2026-11-17" }, { status: "booked", nextCheckOn: "2026-11-10" }],
      ["2026-11-10", { type: "report_received" }, { status: "closed", nextCheckOn: null }],
    ];
    for (const [i, [day, event, expected]] of steps.entries()) {
      today = day;
      const res = await log(id, { version: i + 1, ...event });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ ...expected, version: i + 2 });
    }
    const { body } = await api().get(`/api/referrals/${id}`);
    expect(body.events.map((e: { type: string }) => e.type)).toEqual([
      "created", "fax_received", "waitlist_given", "appointment_booked", "clinic_visit_set", "report_received",
    ]);
    expect(body.note).toBe(
      [
        "Referral to Sample Retina: Floaters",
        "2026-06-10  Referral recorded, fax sent 2026-06-10",
        "2026-06-15  Office confirmed they received the fax",
        "2026-07-15  Waitlist: 6 to 9 months",
        "2026-10-15  Appointment booked for 2026-11-02",
        "2026-10-20  Patient's visit here is on 2026-11-17",
        "2026-11-10  Report received",
        "Closed, no more checks",
      ].join("\n"),
    );
  });

  it("accepts an appointment that already happened", async () => {
    const { id } = await create({ sentOn: "2026-05-27" });
    const res = await log(id, { version: 1, type: "appointment_booked", appointmentOn: "2026-06-06" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "booked", appointmentOn: "2026-06-06", nextCheckOn: "2026-06-20" });
  });

  it("keeps the first sent date in the history when resent", async () => {
    const { id } = await create({ sentOn: "2026-05-27" });
    const { body } = await log(id, { version: 1, type: "resent" });
    expect(body.sentOn).toBe("2026-06-10");
    expect(body.events[1].details).toEqual({ previousSentOn: "2026-05-27" });
  });

  it("refuses any event on a closed referral with 422", async () => {
    const { id } = await create({ officeId: family });
    const res = await log(id, { version: 1, type: "no_answer" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("referral_closed");
    expect(await eventCount(id)).toBe(1);
  });

  it.each([
    ["no version", { type: "no_answer" }, 400],
    ["unknown type", { version: 1, type: "teleported" }, 400],
    ["missing date", { version: 1, type: "appointment_booked" }, 400],
    ["appointment before the fax", { version: 1, type: "appointment_booked", appointmentOn: "2026-06-09" }, 422],
    ["too many months", { version: 1, type: "waitlist_given", minMonths: 1, maxMonths: 37 }, 422],
    ["old version", { version: 0, type: "no_answer" }, 409],
  ])("refuses %s and saves nothing", async (_label, body, status) => {
    const { id } = await create();
    expect((await log(id, body)).status).toBe(status);
    expect(await eventCount(id)).toBe(1);
  });

  it("two people at once: exactly one succeeds, the other gets 409", async () => {
    // Races depend on timing, so run 20 of them.
    for (let round = 0; round < 20; round++) {
      const { id } = await create();
      const results = await Promise.all([
        log(id, { version: 1, type: "fax_received" }),
        log(id, { version: 1, type: "no_answer" }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(results.find((r) => r.status === 409)!.body.error.message).toMatch(/refresh/i);
      expect(await eventCount(id)).toBe(2); // created + the one that won
    }
  });

  it("a failure halfway leaves no event behind", async () => {
    const { id } = await create();
    // The event is inserted first, then the referral is updated. Make the update fail.
    await pool.query(`
      CREATE FUNCTION fail_for_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken on purpose'; END $$;
      CREATE TRIGGER fail_for_test BEFORE UPDATE ON referrals FOR EACH ROW EXECUTE FUNCTION fail_for_test();`);
    const quiet = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await log(id, { version: 1, type: "fax_received" });
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toContain("broken on purpose");
      expect(quiet).toHaveBeenCalledWith(expect.objectContaining({ message: "broken on purpose" }));
    } finally {
      quiet.mockRestore();
      await pool.query("DROP TRIGGER fail_for_test ON referrals; DROP FUNCTION fail_for_test()");
    }
    expect(await eventCount(id)).toBe(1);
    expect((await api().get(`/api/referrals/${id}`)).body).toMatchObject({ status: "awaiting_confirmation", version: 1 });
  });
});

describe("GET /api/worklist", () => {
  it("lists what is due today or earlier, by office, urgent first", async () => {
    await create({ patientName: "Due today", sentOn: "2026-05-27", officeId: cornea });
    await create({ patientName: "Overdue", sentOn: "2026-05-01" });
    await create({ patientName: "Urgent", sentOn: "2026-06-05", isUrgent: true });
    await create({ patientName: "Tomorrow", sentOn: "2026-05-28" });
    await create({ patientName: "Closed", sentOn: "2026-05-01", officeId: family });

    const { body } = await api().get("/api/worklist");
    expect(body).toMatchObject({ today: "2026-06-10", counts: { due: 3, urgent: 1, open: 4 } });
    expect(
      body.offices.map((g: any) => [g.office.name, g.referrals.map((r: any) => r.patientName)]),
    ).toEqual([["Sample Retina", ["Urgent", "Overdue"]], ["Example Cornea", ["Due today"]]]);
  });

  it("drops a referral once it has been dealt with", async () => {
    const { id } = await create({ sentOn: "2026-05-27" });
    await log(id, { version: 1, type: "waitlist_given", minMonths: 6, maxMonths: 9 });
    expect((await api().get("/api/worklist")).body).toMatchObject({ counts: { due: 0, urgent: 0, open: 1 }, offices: [] });
  });
});

describe("GET /api/referrals", () => {
  const names = (body: any) => body.referrals.map((r: any) => r.patientName);

  it.each([["waiting", { }], ["closed", { family: true }]])("pages through %s without gaps or repeats", async (view, o: any) => {
    for (let i = 0; i < 45; i++) {
      // Only 3 different dates, so pages break in the middle of a tie.
      await create({ patientName: `P${i}`, sentOn: `2026-06-0${1 + (i % 3)}`, officeId: o.family ? family : retina });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    const sizes: number[] = [];
    do {
      const { body }: any = await api().get("/api/referrals").query({ view, ...(cursor ? { cursor } : {}) });
      seen.push(...names(body));
      sizes.push(body.referrals.length);
      cursor = body.nextCursor;
    } while (cursor);
    expect(sizes).toEqual([20, 20, 5]);
    expect(new Set(seen).size).toBe(45);
  });

  it("searches part of a name, ignoring case, within the chosen view", async () => {
    await create({ patientName: "Avery Testerly" });
    await create({ patientName: "Blake 100% Mockford" });
    await create({ patientName: "Avery Closed", officeId: family });
    const search = async (query: object) => names((await api().get("/api/referrals").query(query)).body);
    expect(await search({ search: "aVeR" })).toEqual(["Avery Testerly"]);
    expect(await search({ search: "avery", view: "closed" })).toEqual(["Avery Closed"]);
    expect(await search({ search: "%" })).toEqual(["Blake 100% Mockford"]); // not a wildcard
    expect(await search({ search: "nobody" })).toEqual([]);
  });

  it.each([{ view: "everything" }, { cursor: "junk" }, { cursor: "2026-99-99_1" }, { cursor: "2026-02-30_1" }, { view: "closed", cursor: "2026-06-10_1" }])(
    "refuses %j with 400",
    async (query) => {
      expect((await api().get("/api/referrals").query(query)).status).toBe(400);
    },
  );
});

it("GET /api/referrals/:id: 404 for an unknown id, 400 for nonsense", async () => {
  expect((await api().get("/api/referrals/999")).status).toBe(404);
  expect((await api().get("/api/referrals/abc")).status).toBe(400);
  expect((await api().get("/api/referrals/99999999999")).status).toBe(400);
});

it("GET /api/offices lists offices by name", async () => {
  const { body } = await api().get("/api/offices");
  expect(body.offices.map((o: any) => o.name)).toEqual(["Example Cornea", "Pretend Family", "Sample Retina"]);
});

describe("the database itself refuses", () => {
  it.each(["UPDATE referral_events SET type = 'no_answer'", "DELETE FROM referral_events"])("%s", async (sql) => {
    await create();
    await expect(pool.query(sql)).rejects.toThrow(/append-only/);
  });

  it.each([
    ["an open referral with no next check", "next_check_on = NULL", "next_check_unless_closed"],
    ["a closed referral with a next check", "status = 'closed'", "next_check_unless_closed"],
    ["an unknown status", "status = 'lost'", "referrals_status_check"],
    ["37 months", "waitlist_told_on = '2026-06-10', waitlist_min_months = 1, waitlist_max_months = 37", "waitlist_months_valid"],
    ["min above max", "waitlist_told_on = '2026-06-10', waitlist_min_months = 4, waitlist_max_months = 3", "waitlist_months_valid"],
    ["a minimum with no maximum", "waitlist_min_months = 4", "waitlist_all_or_nothing"],
    ["booked with no appointment", "status = 'booked'", "booked_has_appointment"],
  ])("%s", async (_label, change, constraint) => {
    await create();
    await expect(pool.query(`UPDATE referrals SET ${change}`)).rejects.toMatchObject({ constraint });
  });
});
