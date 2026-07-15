import type { Order as OrderRow, OrderItem as ItemRow } from "../generated/prisma/client.js";
import type {
  Order,
  OrderItem,
  OrderStatus,
  OrderType,
  PaymentMethod,
  SelectedOption,
} from "@pos/shared";

export function toOrderItem(row: ItemRow): OrderItem {
  return {
    id: row.id,
    orderId: row.orderId,
    productId: row.productId,
    nameSnapshot: row.nameSnapshot,
    priceSnapshotCents: row.priceSnapshotCents,
    quantity: row.quantity,
    selectedOptions: row.selectedOptions as unknown as SelectedOption[],
    lineTotalCents: row.lineTotalCents,
  };
}

export function toOrder(row: OrderRow & { items: ItemRow[] }): Order {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    type: row.type as OrderType,
    status: row.status as OrderStatus,
    paymentMethod: row.paymentMethod as PaymentMethod,
    items: row.items.map(toOrderItem),
    totalCents: row.totalCents,
    voidReason: row.voidReason ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
