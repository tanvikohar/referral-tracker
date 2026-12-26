import express from "express";
import type { Pool } from "pg";
import { errorHandler, notFoundHandler } from "./errors";
import { healthRouter } from "./routes/health";
import { referralsRouter } from "./routes/referrals";
import { todayInEdmonton } from "./today";

/**
 * Builds the app without starting a server. Tests pass in their own pool
 * (pointing at the test database), can fix the date, and drive the app with supertest.
 */
export function createApp(pool: Pool, today: () => string = todayInEdmonton): express.Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  app.use(healthRouter(pool));
  app.use("/api", referralsRouter(pool, today));

  // Order matters: these run only if no route above handled the request.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
