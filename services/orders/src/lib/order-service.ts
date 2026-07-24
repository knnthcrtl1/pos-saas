/**
 * Order lifecycle. All writes go through here; every status change is validated
 * against the transition table so the saga and the UI can never corrupt state.
 *
 * PENDING_PAYMENT → PAID → (PREPARING | NEEDS_ATTENTION) → READY → COMPLETED
 * Any non-terminal status → VOIDED (reason required).
 */
import { Prisma } from "../generated/prisma/client.js";
import {
  OrderStatus,
  PaymentMethod,
  computeOrderTotals,
  lineTotal,
  sum,
  type CreateOrderSnapshotRequest,
  type OrderTotals,
  type ScPwdHolder,
} from "@pos/shared";
import { prisma } from "../db/client.js";

type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;

export class OrderError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 409,
  ) {
    super(message);
  }
}

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING_PAYMENT]: [OrderStatus.PAID, OrderStatus.VOIDED],
  [OrderStatus.PAID]: [
    OrderStatus.PREPARING,
    OrderStatus.NEEDS_ATTENTION,
    OrderStatus.VOIDED,
  ],
  [OrderStatus.NEEDS_ATTENTION]: [OrderStatus.VOIDED],
  [OrderStatus.PREPARING]: [OrderStatus.READY, OrderStatus.VOIDED],
  [OrderStatus.READY]: [OrderStatus.COMPLETED, OrderStatus.VOIDED],
  [OrderStatus.COMPLETED]: [],
  [OrderStatus.VOIDED]: [],
};

function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!TRANSITIONS[from].includes(to)) {
    throw new OrderError("INVALID_TRANSITION", `Cannot move order from ${from} to ${to}`);
  }
}

/** Local calendar date (server timezone) — the business day for order numbering. */
export function businessDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = (now.getMonth() + 1).toString().padStart(2, "0");
  const d = now.getDate().toString().padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Creates an order from gateway-snapshotted lines. Line totals and the order
 * total are recomputed here (single source of truth for money math).
 * CARD is the simulated instant payment → order is born PAID; CASH waits for
 * the cashier. Returns the order plus whether an order.paid publish is due.
 */
export async function createOrder(
  input: CreateOrderSnapshotRequest,
): Promise<{ order: OrderWithItems; publishPaid: boolean }> {
  if (input.items.length === 0) {
    throw new OrderError("EMPTY_ORDER", "Order must contain at least one item", 400);
  }

  const lines = input.items.map((item) => {
    const optionDelta = sum(item.selectedOptions.map((o) => o.priceDeltaCents));
    return {
      ...item,
      scPwdEligible: item.scPwdEligible ?? true,
      lineTotalCents: lineTotal(item.priceSnapshotCents + optionDelta, item.quantity),
    };
  });
  const totals = computeOrderTotals(
    lines.map((l) => ({
      lineTotalCents: l.lineTotalCents,
      scPwdEligible: l.scPwdEligible,
    })),
    input.scPwd ?? null,
  );
  const isCard = input.paymentMethod === PaymentMethod.CARD;
  const date = businessDate();

  const order = await prisma.$transaction(async (tx) => {
    const counter = await tx.orderCounter.upsert({
      where: { businessDate: date },
      update: { counter: { increment: 1 } },
      create: { businessDate: date, counter: 1 },
    });
    return tx.order.create({
      data: {
        orderNumber: counter.counter.toString().padStart(3, "0"),
        businessDate: date,
        type: input.type,
        status: isCard ? OrderStatus.PAID : OrderStatus.PENDING_PAYMENT,
        paymentMethod: input.paymentMethod,
        ...totalsData(totals, input.scPwd),
        items: {
          create: lines.map((line) => ({
            productId: line.productId,
            nameSnapshot: line.nameSnapshot,
            priceSnapshotCents: line.priceSnapshotCents,
            quantity: line.quantity,
            selectedOptions: line.selectedOptions as unknown as Prisma.InputJsonValue,
            lineTotalCents: line.lineTotalCents,
            scPwdEligible: line.scPwdEligible,
          })),
        },
      },
      include: { items: true },
    });
  });

  return { order, publishPaid: isCard };
}

/** Maps a computed breakdown (+ optional cardholder) onto the Order columns. */
function totalsData(totals: OrderTotals, scPwd?: ScPwdHolder | null) {
  return {
    totalCents: totals.totalDueCents,
    vatableSalesCents: totals.vatableSalesCents,
    vatAmountCents: totals.vatAmountCents,
    vatExemptSalesCents: totals.vatExemptSalesCents,
    zeroRatedSalesCents: totals.zeroRatedSalesCents,
    discountCents: totals.scPwdDiscountCents,
    scPwdIdNumber: scPwd?.idNumber ?? null,
    scPwdName: scPwd?.name ?? null,
  };
}

async function getOrThrow(orderId: string): Promise<OrderWithItems> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order) throw new OrderError("NOT_FOUND", "Order not found", 404);
  return order;
}

/** SC/PWD details a cashier may attach when collecting payment. */
export interface PayOptions {
  scPwd?: ScPwdHolder | null;
  /** Order-item ids the cashier flags as excluded (alcohol/tobacco). */
  excludedItemIds?: string[];
}

/**
 * Cashier marks a cash order as paid. May attach an SC/PWD discount at this
 * point: totals are recomputed from the order's stored lines (an item is
 * eligible only if it was created eligible AND not excluded here), the VAT
 * breakdown is finalized, and excluded lines are persisted as ineligible so the
 * receipt reflects what was charged. Caller publishes order.paid on success.
 */
export async function markPaid(
  orderId: string,
  opts: PayOptions = {},
): Promise<OrderWithItems> {
  const order = await getOrThrow(orderId);
  assertTransition(order.status as OrderStatus, OrderStatus.PAID);

  const excluded = new Set(opts.excludedItemIds ?? []);
  const effective = order.items.map((item) => ({
    id: item.id,
    scPwdEligible: item.scPwdEligible && !excluded.has(item.id),
  }));
  const totals = computeOrderTotals(
    order.items.map((item) => ({
      lineTotalCents: item.lineTotalCents,
      scPwdEligible:
        effective.find((e) => e.id === item.id)?.scPwdEligible ?? false,
    })),
    opts.scPwd ?? null,
  );

  return prisma.$transaction(async (tx) => {
    // Persist any newly-excluded lines so the stored eligibility matches the sale.
    for (const item of effective) {
      const original = order.items.find((i) => i.id === item.id);
      if (original && original.scPwdEligible !== item.scPwdEligible) {
        await tx.orderItem.update({
          where: { id: item.id },
          data: { scPwdEligible: item.scPwdEligible },
        });
      }
    }
    return tx.order.update({
      where: { id: orderId },
      data: { status: OrderStatus.PAID, ...totalsData(totals, opts.scPwd) },
      include: { items: true },
    });
  });
}

/** Kitchen/serving transitions: PREPARING → READY → COMPLETED. */
export async function advanceStatus(
  orderId: string,
  to: OrderStatus,
): Promise<OrderWithItems> {
  if (to === OrderStatus.PAID || to === OrderStatus.VOIDED) {
    throw new OrderError("INVALID_TRANSITION", `Use the dedicated endpoint for ${to}`, 400);
  }
  const order = await getOrThrow(orderId);
  assertTransition(order.status as OrderStatus, to);
  return prisma.order.update({
    where: { id: orderId },
    data: { status: to },
    include: { items: true },
  });
}

/**
 * Void with required reason. Caller publishes order.voided on success;
 * `wasDeducted` tells inventory whether stock had been taken (it also verifies
 * against its own movement log, so this flag is advisory).
 */
export async function voidOrder(
  orderId: string,
  reason: string,
): Promise<{ order: OrderWithItems; wasDeducted: boolean }> {
  const order = await getOrThrow(orderId);
  assertTransition(order.status as OrderStatus, OrderStatus.VOIDED);
  const wasDeducted =
    order.status === OrderStatus.PREPARING || order.status === OrderStatus.READY;
  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { status: OrderStatus.VOIDED, voidReason: reason },
    include: { items: true },
  });
  return { order: updated, wasDeducted };
}

/**
 * Saga reactions to inventory outcomes — idempotent via processed_events in the
 * same transaction, and tolerant of the order having moved on already.
 */
export async function applyInventoryOutcome(
  eventId: string,
  orderId: string,
  outcome: "deducted" | "failed",
): Promise<"applied" | "skipped"> {
  return prisma.$transaction(async (tx) => {
    const seen = await tx.processedEvent.findUnique({ where: { eventId } });
    if (seen) return "skipped";
    await tx.processedEvent.create({ data: { eventId } });

    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order || order.status !== OrderStatus.PAID) return "skipped";

    await tx.order.update({
      where: { id: orderId },
      data: {
        status:
          outcome === "deducted" ? OrderStatus.PREPARING : OrderStatus.NEEDS_ATTENTION,
      },
    });
    return "applied";
  });
}
