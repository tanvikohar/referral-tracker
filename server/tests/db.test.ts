import { buildPoolConfig, createPool } from "../src/db";
import { TEST_DATABASE_URL } from "./testDb";

describe("buildPoolConfig", () => {
  const url = "postgres://tracker:p%40ss@db.example.com:5432/referral_tracker";

  it("disable: no TLS", () => {
    expect(buildPoolConfig(url, { mode: "disable" })).toEqual({ connectionString: url, ssl: false });
  });

  it("require: encrypted, certificate not verified", () => {
    expect(buildPoolConfig(url, { mode: "require" }).ssl).toEqual({ rejectUnauthorized: false });
  });

  it("verify-full: certificate and hostname verified, with an optional custom CA", () => {
    expect(buildPoolConfig(url, { mode: "verify-full" }).ssl).toEqual({ rejectUnauthorized: true });
    expect(buildPoolConfig(url, { mode: "verify-full", caCert: "PEM" }).ssl).toEqual({
      rejectUnauthorized: true,
      ca: "PEM",
    });
  });

  it("removes TLS params from the URL so DATABASE_SSL decides, and keeps everything else", () => {
    const withParams = `${url}?sslmode=disable&application_name=tracker&ssl=false&sslrootcert=/x`;
    const config = buildPoolConfig(withParams, { mode: "require" });
    expect(config.connectionString).toBe(`${url}?application_name=tracker`);
    expect(config.ssl).toEqual({ rejectUnauthorized: false });
  });

  it("keeps a percent-encoded password intact", () => {
    expect(new URL(buildPoolConfig(url, { mode: "disable" }).connectionString!).password).toBe("p%40ss");
  });
});

describe("DATE columns", () => {
  it.each(["2026-01-01", "2026-03-08", "2028-02-29", "2026-12-31"])(
    "come back as the same calendar date string: %s",
    async (date) => {
      const pool = createPool(TEST_DATABASE_URL);
      try {
        const { rows } = await pool.query("SELECT $1::date AS day", [date]);
        expect(rows[0].day).toBe(date);
      } finally {
        await pool.end();
      }
    },
  );
});
