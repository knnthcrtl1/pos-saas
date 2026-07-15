import { EventType, makeEnvelope } from "@pos/shared";
import type { EventBus } from "@pos/event-bus";
import type { Shortfall } from "../lib/stock-service.js";

export async function publishDeducted(bus: EventBus, orderId: string): Promise<void> {
  await bus.publish(makeEnvelope(EventType.INVENTORY_DEDUCTED, { orderId }));
}

export async function publishDeductionFailed(
  bus: EventBus,
  orderId: string,
  shortfalls: Shortfall[],
): Promise<void> {
  await bus.publish(
    makeEnvelope(EventType.INVENTORY_DEDUCTION_FAILED, { orderId, shortfalls }),
  );
}

export async function publishRestored(bus: EventBus, orderId: string): Promise<void> {
  await bus.publish(makeEnvelope(EventType.INVENTORY_RESTORED, { orderId }));
}
