/**
 * Wire/transport shapes shared between services, the gateway, and the web UI.
 * These mirror the service-owned entities but carry no Prisma coupling — plain data.
 */
import type { Cents } from "./money.js";
import type {
  OrderStatus,
  OrderType,
  PaymentMethod,
  StockMovementReason,
} from "./enums.js";

// --- catalog service ---

export interface Category {
  id: string;
  name: string;
  /** Display ordering, ascending. */
  sortOrder: number;
}

export interface Product {
  id: string;
  categoryId: string;
  name: string;
  priceCents: Cents;
  /** Whether the product is orderable (independent of stock). */
  active: boolean;
  /** Hex color used as the product tile "image" on kiosk/POS grids. */
  imageColor: string;
  /** Stock quantity at or below which admin shows a low-stock warning. */
  lowStockThreshold: number;
}

/** One selectable choice within an option group (e.g. "Large" in "Drink Size"). */
export interface OptionChoice {
  id: string;
  label: string;
  /** Extra charge for choosing this, added to the line's unit price. */
  priceDeltaCents: Cents;
}

/**
 * An option group attached to a product (e.g. "Drink Size", "Extra Rice").
 * `choices` is stored as JSON in the catalog DB.
 */
export interface ProductOption {
  id: string;
  productId: string;
  name: string;
  choices: OptionChoice[];
}

// --- orders service ---

/** Snapshot of one chosen option, denormalized onto the order line as JSON. */
export interface SelectedOption {
  optionId: string;
  optionName: string;
  choiceId: string;
  choiceLabel: string;
  priceDeltaCents: Cents;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  /** Denormalized name/price snapshot at time of order. */
  nameSnapshot: string;
  priceSnapshotCents: Cents;
  quantity: number;
  selectedOptions: SelectedOption[];
  /** (priceSnapshot + option deltas) × quantity. */
  lineTotalCents: Cents;
}

export interface Order {
  id: string;
  /** Human-facing daily sequence, zero-padded, e.g. "042". Resets each day. */
  orderNumber: string;
  type: OrderType;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  items: OrderItem[];
  totalCents: Cents;
  /** Required when status is VOIDED. */
  voidReason?: string;
  createdAt: string;
  updatedAt: string;
}

// --- inventory service ---

export interface StockLevel {
  productId: string;
  quantity: number;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  /** Signed change: negative for deductions, positive for restores/restocks. */
  delta: number;
  reason: StockMovementReason;
  /** Correlating order id, when the movement stems from one. */
  orderRef?: string;
  createdAt: string;
}
