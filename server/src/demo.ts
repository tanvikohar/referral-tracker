import type { Pool } from "pg";
import type { CalendarDate } from "./dates";
import { seed } from "./seed";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Demo mode: replaces everything in the database with the made-up data, now and
 * then every 24 hours, so visitors always find a sensible list.
 *
 * This deletes the event history, which is never allowed otherwise. It happens
 * only when DEMO_MODE=true. Returns a function that stops the reloading.
 */
export async function startDemo(pool: Pool, today: () => CalendarDate, everyMs = ONE_DAY_MS): Promise<() => void> {
  const reload = async () => {
    console.log(`demo mode: loaded ${await seed(pool, today(), { reset: true })} made-up referrals`);
  };
  // The first load must work, or the app would start with an empty list.
  await reload();

  const timer = setInterval(() => {
    // A later failure keeps yesterday's data, since seed() is one transaction. Try again next time.
    reload().catch((err) => console.error("demo mode: reload failed", err));
  }, everyMs);
  timer.unref(); // don't keep the process alive just for this
  return () => clearInterval(timer);
}
