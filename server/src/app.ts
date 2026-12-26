import { sep } from "node:path";
import express from "express";
import type { Pool } from "pg";
import { errorHandler, notFoundHandler } from "./errors";
import { healthRouter } from "./routes/health";
import { referralsRouter } from "./routes/referrals";
import { todayInEdmonton } from "./today";

export interface AppOptions {
  today?: () => string;
  /** Folder with the built React app, to serve it from the same address as the API. */
  webDir?: string;
}

/**
 * Builds the app without starting a server. Tests pass in their own pool
 * (pointing at the test database), can fix the date, and drive the app with supertest.
 */
export function createApp(pool: Pool, { today = todayInEdmonton, webDir }: AppOptions = {}): express.Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  app.use(healthRouter(pool));
  app.use("/api", referralsRouter(pool, today));

  if (webDir) {
    app.use(
      express.static(webDir, {
        setHeaders: (res, path) => {
          // Vite puts a hash of the content in the names under assets/, so those files
          // never change. index.html does: it says which of them to load.
          const neverChanges = path.includes(`${sep}assets${sep}`);
          res.setHeader("Cache-Control", neverChanges ? "public, max-age=31536000, immutable" : "no-cache");
        },
      }),
    );
  }

  // Order matters: these run only if no route above handled the request.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
