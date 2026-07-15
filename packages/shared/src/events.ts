/**
 * Contracts for the `pos_events` bus channel (Postgres LISTEN/NOTIFY locally; Redis
 * pub/sub when deployed via compose — see packages/event-bus). Envelope shape is
 * referenced across services; the `eventId` is the idempotency key each subscriber
 * records in its `processed_events` table (at-least-once delivery, replay-safe).
 */
import { EventType } from "./enums.js";

export interface EventEnvelope<T extends EventType, P> {
  /** Idempotency key — unique per logical event, stable across redeliveries. */
  eventId: string;
  type: T;
  /** ISO-8601 timestamp. */
  occurredAt: string;
  payload: P;
}

// --- Per-event payloads ---

export interface OrderPaidPayload {
  orderId: string;
  items: { productId: string; quantity: number }[];
}

export interface InventoryDeductedPayload {
  orderId: string;
}

export interface InventoryDeductionFailedPayload {
  orderId: string;
  shortfalls: { productId: string; requested: number; available: number }[];
}

export interface OrderVoidedPayload {
  orderId: string;
  /** Whether stock had already been deducted (drives whether inventory restores it). */
  wasDeducted: boolean;
}

export interface InventoryRestoredPayload {
  orderId: string;
}

// --- Concrete envelope types ---

export type OrderPaidEvent = EventEnvelope<typeof EventType.ORDER_PAID, OrderPaidPayload>;
export type InventoryDeductedEvent = EventEnvelope<
  typeof EventType.INVENTORY_DEDUCTED,
  InventoryDeductedPayload
>;
export type InventoryDeductionFailedEvent = EventEnvelope<
  typeof EventType.INVENTORY_DEDUCTION_FAILED,
  InventoryDeductionFailedPayload
>;
export type OrderVoidedEvent = EventEnvelope<
  typeof EventType.ORDER_VOIDED,
  OrderVoidedPayload
>;
export type InventoryRestoredEvent = EventEnvelope<
  typeof EventType.INVENTORY_RESTORED,
  InventoryRestoredPayload
>;

/** Discriminated union over `type` of every event on the channel. */
export type DomainEvent =
  | OrderPaidEvent
  | InventoryDeductedEvent
  | InventoryDeductionFailedEvent
  | OrderVoidedEvent
  | InventoryRestoredEvent;

/** Maps an event type to its full envelope type. */
export type EventOf<T extends EventType> = Extract<DomainEvent, { type: T }>;
/** Maps an event type to its payload type. */
export type PayloadOf<T extends EventType> = EventOf<T>["payload"];

/**
 * Build a fresh envelope: generates the idempotency `eventId` and stamps `occurredAt`.
 * Publishers call this; subscribers narrow received events with `isEvent`.
 */
export function makeEnvelope<T extends EventType>(
  type: T,
  payload: PayloadOf<T>,
): EventOf<T> {
  return {
    // Web Crypto — available in Node ≥19 and browsers, keeping this package isomorphic.
    eventId: globalThis.crypto.randomUUID(),
    type,
    occurredAt: new Date().toISOString(),
    payload,
  } as EventOf<T>;
}

/** Type guard narrowing a DomainEvent to a specific event type. */
export function isEvent<T extends EventType>(
  event: DomainEvent,
  type: T,
): event is EventOf<T> {
  return event.type === type;
}
