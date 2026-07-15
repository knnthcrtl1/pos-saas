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
  port: Number(process.env.ORDERS_PORT ?? 3003),
  databaseUrl: process.env.ORDERS_DATABASE_URL ?? "",
  busUrl: process.env.BUS_DATABASE_URL ?? "",
};
