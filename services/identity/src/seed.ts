/**
 * Idempotent identity seed: upserts the demo employees by stable IDs. Passwords
 * are argon2-hashed here (never stored in plaintext or in @pos/shared). Re-running
 * re-hashes and resets the demo passwords — fine for local/dev.
 */
import "./env.js";
import { Role } from "@pos/shared";
import { prisma } from "./db/client.js";
import { hashPassword } from "./lib/auth-service.js";

// Stable UUIDs so re-runs upsert instead of duplicating (matches the catalog/
// inventory seed convention). Suffix encodes the role for readability.
const SEED_USERS = [
  { id: "44444444-4444-4444-8444-444444440001", username: "admin", password: "admin123", role: Role.ADMIN },
  { id: "44444444-4444-4444-8444-444444440002", username: "cashier", password: "cashier123", role: Role.CASHIER },
  { id: "44444444-4444-4444-8444-444444440003", username: "kitchen", password: "kitchen123", role: Role.KITCHEN },
];

for (const { id, username, password, role } of SEED_USERS) {
  const passwordHash = await hashPassword(password);
  await prisma.user.upsert({
    where: { id },
    update: { username, passwordHash, role, active: true },
    create: { id, username, passwordHash, role, active: true },
  });
}

console.log(
  `Identity seeded: ${SEED_USERS.length} users →\n` +
    SEED_USERS.map((u) => `  ${u.role.padEnd(7)}  ${u.username} / ${u.password}`).join("\n"),
);
await prisma.$disconnect();
