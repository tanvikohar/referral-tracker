import type { Pool } from "pg";
import { ConfigError, loadConfig } from "./config";
import { addDays, CalendarDate } from "./dates";
import { createPool, withTransaction } from "./db";
import { createReferralIn, logEventIn } from "./referrals";
import type { ReferralEvent } from "./rules";
import { todayInEdmonton } from "./today";

// Everything here is invented. Numbers use 555-01xx, which is reserved for fiction.
const OFFICES = [
  { name: "Example Retina Centre", phone: "780-555-0101", family: false },
  { name: "Sample Cornea Clinic", phone: "780-555-0102", family: false },
  { name: "Placeholder Glaucoma Group", phone: "780-555-0103", family: false },
  { name: "Madeup Eye Surgery", phone: "780-555-0104", family: false },
  { name: "Pretend Family Practice", phone: "780-555-0105", family: true },
];

type Step = [daysAgo: number, event: (day: (offset: number) => CalendarDate) => ReferralEvent];
const fax: Step[1] = () => ({ type: "fax_received" });
const noChange: Step[1] = () => ({ type: "no_change" });
const noAnswer: Step[1] = () => ({ type: "no_answer" });
const resent: Step[1] = () => ({ type: "resent" });
const report: Step[1] = () => ({ type: "report_received" });
const waitlist = (minMonths: number, maxMonths: number): Step[1] => () => ({ type: "waitlist_given", minMonths, maxMonths });
const cancelled = (reason: string): Step[1] => () => ({ type: "cancelled", reason });
/** Offsets are days from today: -3 is three days ago, 10 is ten days from now. */
const booked = (offset: number): Step[1] => (day) => ({ type: "appointment_booked", appointmentOn: day(offset) });
const visit = (offset: number): Step[1] => (day) => ({ type: "clinic_visit_set", clinicVisitOn: day(offset) });

const REFERRALS: Array<{ patient: string; office: number; reason: string; urgent?: boolean; sent: number; steps?: Step[] }> = [
  // Due today or overdue
  { patient: "Avery Testerly", office: 0, reason: "Possible retinal tear", urgent: true, sent: 5 },
  { patient: "Blake Samplewood", office: 0, reason: "Macular changes", sent: 17 },
  { patient: "Casey Mockford", office: 1, reason: "Corneal thinning", sent: 20 },
  { patient: "Devon Demoson", office: 2, reason: "Raised eye pressure", urgent: true, sent: 14, steps: [[10, fax]] },
  { patient: "Emery Testerly", office: 2, reason: "Glaucoma assessment", sent: 45, steps: [[35, fax]] },
  { patient: "Finley Samplewood", office: 3, reason: "Cataract assessment", sent: 80, steps: [[70, waitlist(2, 4)], [35, noChange]] },
  { patient: "Gray Mockford", office: 3, reason: "Cataract assessment", sent: 70, steps: [[60, booked(-18)]] },
  { patient: "Harper Demoson", office: 1, reason: "Corneal scar", sent: 40, steps: [[30, booked(-9)], [12, visit(4)]] },
  { patient: "Indigo Testerly", office: 0, reason: "Diabetic eye exam", sent: 21, steps: [[5, noAnswer]] },
  // Waiting, nothing to do today
  { patient: "Jules Samplewood", office: 0, reason: "Floaters", sent: 3 },
  { patient: "Kai Mockford", office: 1, reason: "Dry eye, not improving", sent: 6 },
  { patient: "Lane Demoson", office: 2, reason: "Suspicious optic nerve", urgent: true, sent: 0 },
  { patient: "Morgan Testerly", office: 3, reason: "Cataract assessment", sent: 18, steps: [[4, resent]] },
  { patient: "Noel Samplewood", office: 0, reason: "Macular changes", sent: 15, steps: [[6, fax]] },
  { patient: "Oakley Mockford", office: 1, reason: "Contact lens intolerance", sent: 30, steps: [[20, fax]] },
  { patient: "Parker Demoson", office: 3, reason: "Cataract assessment", sent: 40, steps: [[28, waitlist(9, 12)]] },
  { patient: "Quinn Testerly", office: 2, reason: "Glaucoma assessment", sent: 60, steps: [[50, waitlist(6, 9)]] },
  { patient: "Reese Samplewood", office: 0, reason: "Retinal scan", urgent: true, sent: 12, steps: [[8, fax], [3, waitlist(1, 2)]] },
  { patient: "Sage Mockford", office: 1, reason: "Corneal thinning", sent: 25, steps: [[15, booked(20)]] },
  { patient: "Tatum Demoson", office: 3, reason: "Cataract assessment", sent: 35, steps: [[25, booked(10)], [20, visit(30)]] },
  // Closed
  { patient: "Umber Testerly", office: 0, reason: "Floaters", sent: 60, steps: [[50, booked(-30)], [22, report]] },
  { patient: "Vale Samplewood", office: 2, reason: "Glaucoma assessment", sent: 90, steps: [[80, fax], [70, booked(-40)], [33, report]] },
  { patient: "Wren Mockford", office: 1, reason: "Corneal scar", sent: 30, steps: [[19, cancelled("Patient chose another office")]] },
  { patient: "Xen Demoson", office: 4, reason: "Eye exam report", sent: 8 },
  { patient: "Yael Testerly", office: 4, reason: "Diabetic eye exam report", sent: 2 },
];

export class SeedError extends Error {}

/**
 * Loads the made-up data by replaying each referral's history through the
 * same functions the API uses, so the next check dates come from the real rules.
 * All in one transaction: it loads completely or not at all.
 */
export async function seed(pool: Pool, today: CalendarDate, options: { reset?: boolean } = {}): Promise<number> {
  return withTransaction(pool, async (client) => {
    if (options.reset) await client.query("TRUNCATE referral_events, referrals, offices RESTART IDENTITY");
    const { rows: existing } = await client.query("SELECT 1 FROM offices UNION ALL SELECT 1 FROM referrals LIMIT 1");
    if (existing.length > 0) throw new SeedError("The database already has data. Use --reset to replace it.");

    const officeIds: number[] = [];
    for (const o of OFFICES) {
      const { rows } = await client.query(
        "INSERT INTO offices (name, phone, is_family_doctor) VALUES ($1, $2, $3) RETURNING id",
        [o.name, o.phone, o.family],
      );
      officeIds.push(rows[0].id);
    }

    const day = (offset: number) => addDays(today, offset);
    for (const r of REFERRALS) {
      const sentOn = day(-r.sent);
      let referral = await createReferralIn(
        client,
        { patientName: r.patient, officeId: officeIds[r.office], reason: r.reason, isUrgent: r.urgent ?? false, sentOn, clinicVisitOn: null },
        sentOn,
      );
      for (const [daysAgo, event] of r.steps ?? []) {
        referral = await logEventIn(client, referral.id, referral.version, event(day), day(-daysAgo));
      }
    }
    return REFERRALS.length;
  });
}

/** `npm run seed`, or `npm run seed -- --reset` to replace what is there. */
async function main(): Promise<void> {
  const config = loadConfig();
  const reset = process.argv.includes("--reset");
  if (reset && config.nodeEnv === "production") throw new SeedError("--reset deletes everything, so it is refused in production");
  const pool = createPool(config.databaseUrl, { max: 1, ssl: config.databaseSsl });
  try {
    console.log(`loaded ${await seed(pool, todayInEdmonton(), { reset })} made-up referrals`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof ConfigError || err instanceof SeedError ? err.message : err);
    process.exit(1);
  });
}
