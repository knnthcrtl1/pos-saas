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
  identityUrl: process.env.IDENTITY_URL ?? "http://localhost:3004",
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  /** Shared HMAC secret — identity signs access JWTs, the gateway verifies them. */
  jwtSecret: process.env.JWT_SECRET ?? "",
};

if (!env.jwtSecret) {
  throw new Error("JWT_SECRET is not set — add it to the root .env before starting the gateway.");
}
