/**
 * All stock mutations live here, each wrapped in a single transaction with the
 * idempotency check (processed_events) so replays are no-ops and partial
 * deductions can never be observed.
 */
import type { Prisma } from "../generated/prisma/client.js";
import { StockMovementReason } from "@pos/shared";
import { prisma } from "../db/client.js";

type Tx = Prisma.TransactionClient;

export interface Shortfall {
  productId: string;
  requested: number;
  available: number;
}

export type DeductResult =
  | { outcome: "deducted" }
  | { outcome: "already_processed" }
  | { outcome: "insufficient"; shortfalls: Shortfall[] };

export type RestoreResult =
  | { outcome: "restored"; restoredCount: number }
  | { outcome: "already_processed" };

class InsufficientStockError extends Error {
  constructor(readonly productId: string) {
    super(`insufficient stock for ${productId}`);
  }
}

async function alreadyProcessed(tx: Tx, eventId: string): Promise<boolean> {
  const row = await tx.processedEvent.findUnique({ where: { eventId } });
  return row !== null;
}

/** Records the eventId even when the business action failed/no-oped, so replays stay quiet. */
async function markProcessed(eventId: string): Promise<void> {
  await prisma.processedEvent
    .create({ data: { eventId } })
    .catch(() => undefined); // unique violation → concurrent handler already recorded it
}

/**
 * Atomic all-or-nothing deduction for a paid order. The `updateMany` guard
 * (`quantity >= requested`) makes each row decrement race-safe; any failing line
 * aborts the transaction so no partial deduction survives.
 */
export async function deductForOrder(
  eventId: string,
  orderId: string,
  items: { productId: string; quantity: number }[],
): Promise<DeductResult> {
  try {
    return await prisma.$transaction(async (tx) => {
      if (await alreadyProcessed(tx, eventId)) return { outcome: "already_processed" };

      for (const item of items) {
        const res = await tx.stockLevel.updateMany({
          where: { productId: item.productId, quantity: { gte: item.quantity } },
          data: { quantity: { decrement: item.quantity } },
        });
        if (res.count === 0) throw new InsufficientStockError(item.productId);
      }

      await tx.stockMovement.createMany({
        data: items.map((item) => ({
          productId: item.productId,
          delta: -item.quantity,
          reason: StockMovementReason.SALE,
          orderRef: orderId,
        })),
      });
      await tx.processedEvent.create({ data: { eventId } });
      return { outcome: "deducted" };
    });
  } catch (err) {
    if (!(err instanceof InsufficientStockError)) throw err;

    // Transaction rolled back — compute shortfalls from current levels and
    // record the event so a replay doesn't re-attempt forever.
    const levels = await prisma.stockLevel.findMany({
      where: { productId: { in: items.map((i) => i.productId) } },
    });
    const available = new Map(levels.map((l) => [l.productId, l.quantity]));
    const shortfalls: Shortfall[] = items
      .filter((i) => (available.get(i.productId) ?? 0) < i.quantity)
      .map((i) => ({
        productId: i.productId,
        requested: i.quantity,
        available: available.get(i.productId) ?? 0,
      }));
    await markProcessed(eventId);
    return { outcome: "insufficient", shortfalls };
  }
}

/**
 * Restores stock for a voided order by reversing this service's own SALE
 * movements for that order — no cross-service data needed, and inherently
 * correct even if the void event arrives twice (idempotency ledger) or the
 * order was never deducted (zero movements → no-op).
 */
export async function restoreForOrder(
  eventId: string,
  orderId: string,
): Promise<RestoreResult> {
  return prisma.$transaction(async (tx) => {
    if (await alreadyProcessed(tx, eventId)) return { outcome: "already_processed" };

    const sales = await tx.stockMovement.findMany({
      where: { orderRef: orderId, reason: StockMovementReason.SALE },
    });
    const perProduct = new Map<string, number>();
    for (const movement of sales) {
      perProduct.set(
        movement.productId,
        (perProduct.get(movement.productId) ?? 0) - movement.delta, // delta is negative
      );
    }

    for (const [productId, quantity] of perProduct) {
      await tx.stockLevel.upsert({
        where: { productId },
        update: { quantity: { increment: quantity } },
        create: { productId, quantity },
      });
      await tx.stockMovement.create({
        data: {
          productId,
          delta: quantity,
          reason: StockMovementReason.VOID_RESTORE,
          orderRef: orderId,
        },
      });
    }

    await tx.processedEvent.create({ data: { eventId } });
    return { outcome: "restored", restoredCount: perProduct.size };
  });
}

/** Admin restock: add quantity and log a RESTOCK movement. */
export async function restock(productId: string, quantity: number) {
  return prisma.$transaction(async (tx) => {
    const level = await tx.stockLevel.upsert({
      where: { productId },
      update: { quantity: { increment: quantity } },
      create: { productId, quantity },
    });
    await tx.stockMovement.create({
      data: { productId, delta: quantity, reason: StockMovementReason.RESTOCK },
    });
    return level;
  });
}
