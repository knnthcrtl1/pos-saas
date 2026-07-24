import type { FastifyInstance } from "fastify";
import {
  OrderStatus,
  type CreateOrderSnapshotRequest,
  type PayOrderRequest,
  type SalesSummary,
} from "@pos/shared";
import type { EventBus } from "@pos/event-bus";
import { prisma } from "../db/client.js";
import { toOrder } from "../lib/mappers.js";
import {
  advanceStatus,
  businessDate,
  createOrder,
  markPaid,
  voidOrder,
} from "../lib/order-service.js";
import { publishOrderPaid, publishOrderVoided } from "../events/publishers.js";

const scPwdSchema = {
  type: "object",
  required: ["idNumber", "name"],
  additionalProperties: false,
  properties: {
    idNumber: { type: "string", minLength: 1, maxLength: 60 },
    name: { type: "string", minLength: 1, maxLength: 120 },
  },
} as const;

const createOrderBody = {
  type: "object",
  required: ["type", "paymentMethod", "items"],
  additionalProperties: false,
  properties: {
    type: { type: "string", enum: ["DINE_IN", "TAKE_OUT"] },
    paymentMethod: { type: "string", enum: ["CASH", "CARD"] },
    scPwd: scPwdSchema,
    items: {
      type: "array",
      minItems: 1,
      maxItems: 50,
      items: {
        type: "object",
        required: ["productId", "nameSnapshot", "priceSnapshotCents", "quantity", "selectedOptions"],
        additionalProperties: false,
        properties: {
          productId: { type: "string", minLength: 1 },
          nameSnapshot: { type: "string", minLength: 1 },
          priceSnapshotCents: { type: "integer", minimum: 0 },
          quantity: { type: "integer", minimum: 1, maximum: 20 },
          scPwdEligible: { type: "boolean" },
          selectedOptions: {
            type: "array",
            items: {
              type: "object",
              required: ["optionId", "optionName", "choiceId", "choiceLabel", "priceDeltaCents"],
              additionalProperties: false,
              properties: {
                optionId: { type: "string" },
                optionName: { type: "string" },
                choiceId: { type: "string" },
                choiceLabel: { type: "string" },
                priceDeltaCents: { type: "integer", minimum: 0 },
              },
            },
          },
        },
      },
    },
  },
} as const;

const payBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    scPwd: scPwdSchema,
    excludedItemIds: {
      type: "array",
      items: { type: "string", minLength: 1 },
    },
  },
} as const;

const voidBody = {
  type: "object",
  required: ["reason"],
  additionalProperties: false,
  properties: { reason: { type: "string", minLength: 3, maxLength: 300 } },
} as const;

const statusBody = {
  type: "object",
  required: ["status"],
  additionalProperties: false,
  properties: {
    status: { type: "string", enum: ["PREPARING", "READY", "COMPLETED"] },
  },
} as const;

/** Statuses that count as revenue for the dashboard. */
const SALE_STATUSES: string[] = [
  OrderStatus.PAID,
  OrderStatus.PREPARING,
  OrderStatus.READY,
  OrderStatus.COMPLETED,
];

export function orderRoutes(bus: EventBus) {
  return async function routes(app: FastifyInstance): Promise<void> {
    app.post<{ Body: CreateOrderSnapshotRequest }>(
      "/orders",
      { schema: { body: createOrderBody } },
      async (req, reply) => {
        const { order, publishPaid } = await createOrder(req.body);
        if (publishPaid) await publishOrderPaid(bus, order);
        return reply.status(201).send({ data: toOrder(order) });
      },
    );

    app.get<{ Querystring: { statuses?: string; date?: string; limit?: string } }>(
      "/orders",
      async (req) => {
        const statuses = req.query.statuses?.split(",").filter(Boolean);
        const date = req.query.date === "today" ? businessDate() : req.query.date;
        const rows = await prisma.order.findMany({
          where: {
            ...(statuses?.length ? { status: { in: statuses } } : {}),
            ...(date ? { businessDate: date } : {}),
          },
          include: { items: true },
          orderBy: { createdAt: "desc" },
          take: Math.min(Number(req.query.limit ?? 200), 500),
        });
        return { data: rows.map(toOrder) };
      },
    );

    app.get<{ Params: { id: string } }>("/orders/:id", async (req, reply) => {
      const row = await prisma.order.findUnique({
        where: { id: req.params.id },
        include: { items: true },
      });
      if (!row) {
        return reply
          .status(404)
          .send({ error: { code: "NOT_FOUND", message: "Order not found" } });
      }
      return { data: toOrder(row) };
    });

    app.post<{
      Params: { id: string };
      Body: PayOrderRequest;
    }>("/orders/:id/pay", { schema: { body: payBody } }, async (req) => {
      const order = await markPaid(req.params.id, {
        scPwd: req.body?.scPwd ?? null,
        excludedItemIds: req.body?.excludedItemIds,
      });
      await publishOrderPaid(bus, order);
      return { data: toOrder(order) };
    });

    app.post<{ Params: { id: string }; Body: { status: OrderStatus } }>(
      "/orders/:id/status",
      { schema: { body: statusBody } },
      async (req) => {
        const order = await advanceStatus(req.params.id, req.body.status);
        return { data: toOrder(order) };
      },
    );

    app.post<{ Params: { id: string }; Body: { reason: string } }>(
      "/orders/:id/void",
      { schema: { body: voidBody } },
      async (req) => {
        const { order, wasDeducted } = await voidOrder(req.params.id, req.body.reason);
        await publishOrderVoided(bus, order.id, wasDeducted);
        return { data: toOrder(order) };
      },
    );

    /** Aggregates for the admin dashboard; gateway proxies this. */
    app.get("/stats/sales", async () => {
      const today = businessDate();
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

      const recent = await prisma.order.findMany({
        where: {
          status: { in: SALE_STATUSES },
          createdAt: { gte: new Date(sevenDaysAgo.toDateString()) },
        },
        include: { items: true },
      });

      const todayOrders = recent.filter((o) => o.businessDate === today);
      const perProduct = new Map<string, { name: string; quantitySold: number }>();
      for (const order of todayOrders) {
        for (const item of order.items) {
          const entry = perProduct.get(item.productId) ?? {
            name: item.nameSnapshot,
            quantitySold: 0,
          };
          entry.quantitySold += item.quantity;
          perProduct.set(item.productId, entry);
        }
      }
      const topItems = [...perProduct.entries()]
        .map(([productId, entry]) => ({ productId, ...entry }))
        .sort((a, b) => b.quantitySold - a.quantitySold)
        .slice(0, 5);

      const perDay = new Map<string, { totalCents: number; orderCount: number }>();
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        perDay.set(businessDate(d), { totalCents: 0, orderCount: 0 });
      }
      for (const order of recent) {
        const day = perDay.get(order.businessDate);
        if (!day) continue;
        day.totalCents += order.totalCents;
        day.orderCount += 1;
      }

      const summary: SalesSummary = {
        todayTotalCents: todayOrders.reduce((acc, o) => acc + o.totalCents, 0),
        todayOrderCount: todayOrders.length,
        topItems,
        dailyTotals: [...perDay.entries()].map(([date, v]) => ({ date, ...v })),
      };
      return { data: summary };
    });
  };
}
