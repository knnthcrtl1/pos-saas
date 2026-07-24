/** Loads the monorepo root .env (if present) before anything reads process.env. */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const envFile = path.join(root, ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

export const env = {
  port: Number(process.env.IDENTITY_PORT ?? 3004),
  databaseUrl: process.env.IDENTITY_DATABASE_URL ?? "",
  jwtSecret: process.env.JWT_SECRET ?? "",
  /** Access token lifetime in seconds (short-lived; refresh rotates it). */
  accessTtlSeconds: Number(process.env.ACCESS_TTL_SECONDS ?? 15 * 60),
  /** Refresh token lifetime in seconds (default 7 days). */
  refreshTtlSeconds: Number(process.env.REFRESH_TTL_SECONDS ?? 7 * 24 * 60 * 60),
};

if (!env.jwtSecret) {
  throw new Error("JWT_SECRET is not set — add it to the root .env before starting identity.");
}
