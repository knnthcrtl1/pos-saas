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
  port: Number(process.env.GATEWAY_PORT ?? 8080),
  catalogUrl: process.env.CATALOG_URL ?? "http://localhost:3001",
  inventoryUrl: process.env.INVENTORY_URL ?? "http://localhost:3002",
  ordersUrl: process.env.ORDERS_URL ?? "http://localhost:3003",
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
};

/** Hardcoded admin stub — documented in DECISIONS.md. */
export const ADMIN_USER = "admin";
export const ADMIN_PASSWORD = "admin123";
export const ADMIN_TOKEN = "pos-admin-token";
