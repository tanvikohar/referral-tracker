import { Pool, PoolConfig, types } from "pg";
import type { DatabaseSsl } from "./config";

/**
 * Return DATE columns as plain "YYYY-MM-DD" strings.
 *
 * By default pg turns a DATE into a JavaScript Date at local midnight. A Date
 * is a moment in time, so converting it to another time zone (toISOString()
 * uses UTC) can land on a different day. "Next check" is a day on the
 * calendar, not a moment, so it stays a string all the way through.
 *
 * types.builtins.DATE is 1082, Postgres's id for the DATE type. This setting
 * is global to pg, so it covers every pool in the process.
 */
types.setTypeParser(types.builtins.DATE, (value) => value);

// TLS settings that node-postgres also reads from the URL's query string.
const URL_SSL_PARAMS = ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"];

/**
 * Builds the node-postgres settings for a connection string and TLS mode.
 *
 * TLS params are removed from the URL on purpose. node-postgres lets URL
 * params override the `ssl` option, and it interprets sslmode=require
 * differently from Postgres's own tools. Removing them makes DATABASE_SSL
 * the single source of truth, whatever URL the hosting provider gives us.
 */
export function buildPoolConfig(connectionString: string, ssl: DatabaseSsl): PoolConfig {
  const url = new URL(connectionString);
  for (const param of URL_SSL_PARAMS) url.searchParams.delete(param);

  let sslOption: PoolConfig["ssl"];
  switch (ssl.mode) {
    case "disable":
      sslOption = false;
      break;
    case "require":
      // Encrypted, but anyone presenting a certificate is accepted.
      // Protects against eavesdropping, not against impersonation.
      sslOption = { rejectUnauthorized: false };
      break;
    case "verify-full":
      // Node checks the certificate chain and the hostname by default.
      sslOption = { rejectUnauthorized: true, ...(ssl.caCert ? { ca: ssl.caCert } : {}) };
      break;
  }

  return { connectionString: url.toString(), ssl: sslOption };
}

export interface PoolOptions {
  /**
   * Caps open connections. It is also the real limit on how many
   * transactions run at once: extra requests queue for a free connection.
   */
  max?: number;
  ssl?: DatabaseSsl;
}

export function createPool(connectionString: string, options: PoolOptions = {}): Pool {
  const pool = new Pool({
    ...buildPoolConfig(connectionString, options.ssl ?? { mode: "disable" }),
    max: options.max ?? 10,
    // Fail fast instead of hanging forever if the database is unreachable.
    connectionTimeoutMillis: 10_000,
  });

  // An idle client can lose its connection (e.g. Postgres restarts). pg emits
  // 'error' on the pool; with no listener Node treats it as unhandled and the
  // whole process crashes. Log it instead: the pool discards the broken client.
  pool.on("error", (err) => {
    console.error("Unexpected error on idle Postgres client", err);
  });

  return pool;
}
