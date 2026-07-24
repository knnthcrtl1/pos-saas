/**
 * Domain enums, expressed as `as const` objects plus derived string-literal union
 * types. This avoids TS `enum` (which emits runtime code and is disallowed under
 * erasable-syntax setups) while still giving callers a value object to reference.
 */

/**
 * Order lifecycle. Happy path is PENDING_PAYMENT → PAID → PREPARING → READY → COMPLETED.
 * The saga moves PAID → PREPARING (inventory.deducted) or
 * PAID → NEEDS_ATTENTION (inventory.deduction_failed). Any order may be VOIDED.
 */
export const OrderStatus = {
  PENDING_PAYMENT: "PENDING_PAYMENT",
  PAID: "PAID",
  PREPARING: "PREPARING",
  READY: "READY",
  COMPLETED: "COMPLETED",
  NEEDS_ATTENTION: "NEEDS_ATTENTION",
  VOIDED: "VOIDED",
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const OrderType = {
  DINE_IN: "DINE_IN",
  TAKE_OUT: "TAKE_OUT",
} as const;
export type OrderType = (typeof OrderType)[keyof typeof OrderType];

export const PaymentMethod = {
  /** Kiosk order paid in cash at the counter (cashier marks it paid). */
  CASH: "CASH",
  /** Simulated card payment — auto-paid at placement. */
  CARD: "CARD",
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

/** Why a stock movement happened. Audit trail for StockMovement rows. */
export const StockMovementReason = {
  SALE: "SALE",
  RESTOCK: "RESTOCK",
  VOID_RESTORE: "VOID_RESTORE",
} as const;
export type StockMovementReason =
  (typeof StockMovementReason)[keyof typeof StockMovementReason];

/**
 * Employee roles owned by services/identity. Carried (by name) in the access
 * JWT and enforced at the gateway: admin CRUD = ADMIN; pay/void = CASHIER or
 * ADMIN; kitchen status = KITCHEN or ADMIN.
 */
export const Role = {
  ADMIN: "ADMIN",
  CASHIER: "CASHIER",
  KITCHEN: "KITCHEN",
} as const;
export type Role = (typeof Role)[keyof typeof Role];

/** Event names on the `pos_events` bus channel. */
export const EventType = {
  ORDER_PAID: "order.paid",
  INVENTORY_DEDUCTED: "inventory.deducted",
  INVENTORY_DEDUCTION_FAILED: "inventory.deduction_failed",
  ORDER_VOIDED: "order.voided",
  INVENTORY_RESTORED: "inventory.restored",
} as const;
export type EventType = (typeof EventType)[keyof typeof EventType];
