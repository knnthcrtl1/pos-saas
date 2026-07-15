/**
 * Idempotent inventory seed: ensures a stock level exists for every seed product.
 * Levels that already exist are left untouched (so re-seeding doesn't clobber a
 * demo in progress); new rows get their canonical 25–100 quantity and a RESTOCK
 * movement for the audit trail.
 */
import "./env.js";
import { SEED_STOCK, StockMovementReason } from "@pos/shared";
import { prisma } from "./db/client.js";

let created = 0;
for (const stock of SEED_STOCK) {
  const existing = await prisma.stockLevel.findUnique({
    where: { productId: stock.productId },
  });
  if (existing) continue;
  await prisma.$transaction([
    prisma.stockLevel.create({
      data: { productId: stock.productId, quantity: stock.quantity },
    }),
    prisma.stockMovement.create({
      data: {
        productId: stock.productId,
        delta: stock.quantity,
        reason: StockMovementReason.RESTOCK,
      },
    }),
  ]);
  created += 1;
}

console.log(
  `Inventory seeded: ${created} new stock levels (${SEED_STOCK.length - created} already existed).`,
);
await prisma.$disconnect();
