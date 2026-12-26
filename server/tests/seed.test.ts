import type { Pool } from "pg";
import { createPool } from "../src/db";
import { getWorklist } from "../src/referrals";
import { seed, SeedError } from "../src/seed";
import { TEST_DATABASE_URL, truncateAll } from "./testDb";

let pool: Pool;
beforeAll(() => { pool = createPool(TEST_DATABASE_URL); });
beforeEach(() => truncateAll(pool));
afterAll(() => pool.end());

// Weekends move dates around, so try every day of a week, a month end and a leap day.
it.each(["2026-06-08", "2026-06-09", "2026-06-10", "2026-06-11", "2026-06-12", "2026-06-13", "2026-06-14", "2026-12-31", "2028-02-29"])(
  "loads a sensible list on %s",
  async (today) => {
    expect(await seed(pool, today)).toBe(25);
    const { counts } = await getWorklist(pool, today);
    expect(counts).toEqual({ due: 9, urgent: 2, open: 20 });
    const { rows } = await pool.query("SELECT DISTINCT status FROM referrals");
    expect(rows).toHaveLength(5);
  },
);

it("refuses to add to existing data unless told to reset", async () => {
  await seed(pool, "2026-06-10");
  await expect(seed(pool, "2026-06-10")).rejects.toThrow(SeedError);
  expect(await seed(pool, "2026-06-10", { reset: true })).toBe(25);
  expect((await pool.query("SELECT 1 FROM referrals")).rowCount).toBe(25);
});
