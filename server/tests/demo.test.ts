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

it("loads the made-up data at once, then every 24 hours until it is stopped", async () => {
  // A pretend clock for setInterval only, so the test decides when a day has
  // passed. Everything else, such as the database connection, uses real time.
  jest.useFakeTimers({
    doNotFake: ["Date", "hrtime", "nextTick", "performance", "queueMicrotask", "setImmediate", "clearImmediate", "setTimeout", "clearTimeout"],
  });
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  const HOUR = 60 * 60 * 1000;
  try {
    const stop = await startDemo(pool, () => "2026-06-10");
    expect(await count()).toBe(25);
    await addVisitorsReferral();

    jest.advanceTimersByTime(23 * HOUR);
    await new Promise((r) => setTimeout(r, 100));
    expect(await count()).toBe(26); // not yet

    jest.advanceTimersByTime(1 * HOUR);
    // The reload logs a line when it has finished.
    const deadline = Date.now() + 3000;
    while (log.mock.calls.length < 2 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
    expect(await count()).toBe(25);

    stop();
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    log.mockRestore();
    jest.useRealTimers();
  }
});
