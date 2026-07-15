import { EventType, makeEnvelope } from "@pos/shared";
import type { EventBus } from "@pos/event-bus";
import type { Order as OrderRow, OrderItem as ItemRow } from "../generated/prisma/client.js";

export async function publishOrderPaid(
  bus: EventBus,
  order: OrderRow & { items: ItemRow[] },
): Promise<void> {
  await bus.publish(
    makeEnvelope(EventType.ORDER_PAID, {
      orderId: order.id,
      items: order.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
    }),
  );
}

export async function publishOrderVoided(
  bus: EventBus,
  orderId: string,
  wasDeducted: boolean,
): Promise<void> {
  await bus.publish(makeEnvelope(EventType.ORDER_VOIDED, { orderId, wasDeducted }));
}
