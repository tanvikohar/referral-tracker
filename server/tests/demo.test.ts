import type { Pool } from "pg";
import { createPool } from "../src/db";
import { startDemo } from "../src/demo";
import { TEST_DATABASE_URL, truncateAll } from "./testDb";

let pool: Pool;
beforeAll(() => { pool = createPool(TEST_DATABASE_URL); });
beforeEach(() => truncateAll(pool));
afterAll(() => pool.end());

const count = async () => (await pool.query("SELECT count(*)::int AS n FROM referrals")).rows[0].n;
const addVisitorsReferral = () =>
  pool.query(`INSERT INTO referrals (patient_name, office_id, reason, status, sent_on)
              SELECT 'Added by a visitor', min(id), 'Test', 'closed', '2026-06-10' FROM offices`);

it("loads the made-up data at once, then again and again until it is stopped", async () => {
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  let stop = () => {};
  try {
    stop = await startDemo(pool, () => "2026-06-10", 100);
    expect(await count()).toBe(25);
    await addVisitorsReferral();
    expect(await count()).toBe(26);

    const deadline = Date.now() + 5000;
    while ((await count()) !== 25 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
    expect(await count()).toBe(25);

    stop();
    await new Promise((r) => setTimeout(r, 200)); // let a reload that had already begun finish
    await addVisitorsReferral();
    await new Promise((r) => setTimeout(r, 300));
    expect(await count()).toBe(26);
  } finally {
    stop();
    log.mockRestore();
  }
});
