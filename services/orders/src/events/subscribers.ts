/**
 * Orders' side of the saga: reacts to inventory outcomes.
 *   inventory.deducted         → PAID → PREPARING (into the kitchen queue)
 *   inventory.deduction_failed → PAID → NEEDS_ATTENTION (cashier queue)
 *   inventory.restored         → informational ack, logged only
 */
import { EventType, isEvent } from "@pos/shared";
import type { BusLogger, EventBus } from "@pos/event-bus";
import { applyInventoryOutcome } from "../lib/order-service.js";

export async function registerSubscribers(bus: EventBus, log: BusLogger): Promise<void> {
  await bus.subscribe(async (event) => {
    if (isEvent(event, EventType.INVENTORY_DEDUCTED)) {
      const result = await applyInventoryOutcome(
        event.eventId,
        event.payload.orderId,
        "deducted",
      );
      log.info(`order ${event.payload.orderId}: deduction confirmed (${result})`);
    } else if (isEvent(event, EventType.INVENTORY_DEDUCTION_FAILED)) {
      const result = await applyInventoryOutcome(
        event.eventId,
        event.payload.orderId,
        "failed",
      );
      log.warn(`order ${event.payload.orderId}: deduction FAILED (${result})`);
    } else if (isEvent(event, EventType.INVENTORY_RESTORED)) {
      log.info(`order ${event.payload.orderId}: stock restored after void`);
    }
  });
}
