import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import request from "supertest";
import { createApp } from "../src/app";

// These pages never touch the database, so this pool never connects.
const pool = new Pool({ connectionString: "postgres://localhost:1/nothing" });
let parent: string;
let webDir: string;

beforeAll(() => {
  parent = mkdtempSync(join(tmpdir(), "tracker-web-"));
  webDir = join(parent, "web");
  mkdirSync(join(webDir, "assets"), { recursive: true });
  writeFileSync(join(webDir, "index.html"), "<title>Referral tracker</title>");
  writeFileSync(join(webDir, "assets", "index-abc123.js"), "console.log(1)");
  writeFileSync(join(parent, "secret.txt"), "secret");
});
afterAll(async () => {
  rmSync(parent, { recursive: true });
  await pool.end();
});

it("serves the page, and asks browsers to check for a new version each time", async () => {
  const res = await request(createApp(pool, { webDir })).get("/");
  expect(res.status).toBe(200);
  expect(res.text).toContain("Referral tracker");
  expect(res.headers["cache-control"]).toBe("no-cache");
});

it("lets browsers keep built files, whose names change when their content does", async () => {
  const res = await request(createApp(pool, { webDir })).get("/assets/index-abc123.js");
  expect(res.status).toBe(200);
  expect(res.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
});

it.each(["/api/nothing", "/nothing", "/assets/old-build.js", "/%2e%2e/secret.txt"])("answers 404 as JSON for %s", async (path) => {
  const res = await request(createApp(pool, { webDir })).get(path);
  expect(res.status).toBe(404);
  expect(res.body.error.code).toBe("not_found");
});

it("works without the web app, as in development", async () => {
  expect((await request(createApp(pool)).get("/")).status).toBe(404);
});
