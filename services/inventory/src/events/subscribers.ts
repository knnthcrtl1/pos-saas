/**
 * Inventory's side of the saga: consumes order.paid / order.voided, mutates stock
 * atomically, and publishes the outcome. Handlers are replay-safe (processed_events);
 * on a replay of an already-handled event we intentionally stay silent rather than
 * republish outcomes (documented MVP limitation).
 */
import { EventType, isEvent } from "@pos/shared";
import type { EventBus } from "@pos/event-bus";
import type { BusLogger } from "@pos/event-bus";
import { deductForOrder, restoreForOrder } from "../lib/stock-service.js";
import {
  publishDeducted,
  publishDeductionFailed,
  publishRestored,
} from "./publishers.js";

export async function registerSubscribers(bus: EventBus, log: BusLogger): Promise<void> {
  await bus.subscribe(async (event) => {
    if (isEvent(event, EventType.ORDER_PAID)) {
      const { orderId, items } = event.payload;
      const result = await deductForOrder(event.eventId, orderId, items);
      if (result.outcome === "deducted") {
        log.info(`order ${orderId}: stock deducted`);
        await publishDeducted(bus, orderId);
      } else if (result.outcome === "insufficient") {
        log.warn(`order ${orderId}: insufficient stock (${result.shortfalls.length} lines)`);
        await publishDeductionFailed(bus, orderId, result.shortfalls);
      }
    } else if (isEvent(event, EventType.ORDER_VOIDED)) {
      const { orderId } = event.payload;
      const result = await restoreForOrder(event.eventId, orderId);
      if (result.outcome === "restored") {
        log.info(`order ${orderId}: stock restored (${result.restoredCount} products)`);
        await publishRestored(bus, orderId);
      }
    }
  });
}
