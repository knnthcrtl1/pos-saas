/**
 * Creates the per-service databases on the local PostgreSQL instance:
 *   pos_catalog, pos_inventory, pos_orders  — one per service (never shared)
 *   pos_bus                                 — LISTEN/NOTIFY broker channel only (no tables)
 *
 * Reads ADMIN_DATABASE_URL from .env (superuser connection to the `postgres` db).
 * Idempotent: existing databases are left untouched.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(root, ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const adminUrl = process.env.ADMIN_DATABASE_URL;
if (!adminUrl) {
  console.error(
    "ADMIN_DATABASE_URL is not set. Copy .env.example to .env and fill in your " +
      "local Postgres superuser password.",
  );
  process.exit(1);
}

const DATABASES = ["pos_catalog", "pos_inventory", "pos_orders", "pos_bus", "pos_identity"];

const client = new pg.Client({ connectionString: adminUrl });
try {
  await client.connect();
} catch (err) {
  console.error(`Could not connect to Postgres via ADMIN_DATABASE_URL: ${err.message}`);
  process.exit(1);
}

for (const name of DATABASES) {
  const { rowCount } = await client.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [name],
  );
  if (rowCount > 0) {
    console.log(`= ${name} already exists`);
  } else {
    // CREATE DATABASE cannot be parameterized; names come from the fixed list above.
    await client.query(`CREATE DATABASE ${name}`);
    console.log(`+ created ${name}`);
  }
}

await client.end();
console.log("Database setup complete.");
