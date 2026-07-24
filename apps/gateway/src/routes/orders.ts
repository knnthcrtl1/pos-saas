/**
 * Order composition + passthrough. The gateway resolves catalog snapshots so the
 * orders service never reads another service's data.
 */
import type { FastifyInstance } from "fastify";
import {
  Role,
  type CreateOrderRequest,
  type CreateOrderSnapshotRequest,
  type Order,
  type PayOrderRequest,
  type ProductWithOptions,
} from "@pos/shared";
import { env } from "../env.js";
import { ServiceError, http } from "../lib/service-client.js";
import { requireRole } from "../lib/auth.js";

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
        required: ["productId", "quantity"],
        additionalProperties: false,
        properties: {
          productId: { type: "string", minLength: 1 },
          quantity: { type: "integer", minimum: 1, maximum: 20 },
          scPwdEligible: { type: "boolean" },
          selections: {
            type: "array",
            items: {
              type: "object",
              required: ["optionId", "choiceId"],
              additionalProperties: false,
              properties: {
                optionId: { type: "string" },
                choiceId: { type: "string" },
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

const badRequest = (code: string, message: string) =>
  new ServiceError(400, { error: { code, message } });

async function composeSnapshot(
  input: CreateOrderRequest,
): Promise<CreateOrderSnapshotRequest> {
  const products = await http.get<ProductWithOptions[]>(
    `${env.catalogUrl}/products`,
  );
  const byId = new Map(products.map((p) => [p.id, p]));

  return {
    type: input.type,
    paymentMethod: input.paymentMethod,
    scPwd: input.scPwd,
    items: input.items.map((item) => {
      const product = byId.get(item.productId);
      if (!product || !product.active) {
        throw badRequest(
          "UNKNOWN_PRODUCT",
          `Product not available: ${item.productId}`,
        );
      }
      const selectedOptions = (item.selections ?? []).map((selection) => {
        const option = product.options.find((o) => o.id === selection.optionId);
        const choice = option?.choices.find((c) => c.id === selection.choiceId);
        if (!option || !choice) {
          throw badRequest(
            "BAD_OPTION",
            `Invalid option selection for ${product.name}`,
          );
        }
        return {
          optionId: option.id,
          optionName: option.name,
          choiceId: choice.id,
          choiceLabel: choice.label,
          priceDeltaCents: choice.priceDeltaCents,
        };
      });
      return {
        productId: product.id,
        nameSnapshot: product.name,
        priceSnapshotCents: product.priceCents,
        quantity: item.quantity,
        selectedOptions,
        scPwdEligible: item.scPwdEligible,
      };
    }),
  };
}

export async function orderRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: CreateOrderRequest }>(
    "/api/orders",
    { schema: { body: createOrderBody } },
    async (req, reply) => {
      const snapshot = await composeSnapshot(req.body);
      const order = await http.post<Order>(`${env.ordersUrl}/orders`, snapshot);
      return reply.status(201).send({ data: order });
    },
  );

  app.get<{ Querystring: Record<string, string> }>(
    "/api/orders",
    async (req) => {
      const query = new URLSearchParams(req.query).toString();
      const orders = await http.get<Order[]>(
        `${env.ordersUrl}/orders${query ? `?${query}` : ""}`,
      );
      return { data: orders };
    },
  );

  app.get<{ Params: { id: string } }>("/api/orders/:id", async (req) => {
    return {
      data: await http.get<Order>(`${env.ordersUrl}/orders/${req.params.id}`),
    };
  });

  app.post<{ Params: { id: string }; Body: PayOrderRequest }>(
    "/api/orders/:id/pay",
    { schema: { body: payBody }, preHandler: requireRole(Role.CASHIER, Role.ADMIN) },
    async (req) => {
      return {
        data: await http.post<Order>(
          `${env.ordersUrl}/orders/${req.params.id}/pay`,
          req.body ?? {},
        ),
      };
    },
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    "/api/orders/:id/status",
    { preHandler: requireRole(Role.KITCHEN, Role.ADMIN) },
    async (req) => {
      return {
        data: await http.post<Order>(
          `${env.ordersUrl}/orders/${req.params.id}/status`,
          req.body,
        ),
      };
    },
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    "/api/orders/:id/void",
    { preHandler: requireRole(Role.CASHIER, Role.ADMIN) },
    async (req) => {
      return {
        data: await http.post<Order>(
          `${env.ordersUrl}/orders/${req.params.id}/void`,
          req.body,
        ),
      };
    },
  );
}
