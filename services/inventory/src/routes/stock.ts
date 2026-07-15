import type { FastifyInstance } from "fastify";
import type { RestockRequest, StockLevel, StockMovement } from "@pos/shared";
import type { StockMovementReason } from "@pos/shared";
import { prisma } from "../db/client.js";
import { restock } from "../lib/stock-service.js";

const restockBody = {
  type: "object",
  required: ["productId", "quantity"],
  additionalProperties: false,
  properties: {
    productId: { type: "string", minLength: 1 },
    quantity: { type: "integer", minimum: 1, maximum: 100000 },
  },
} as const;

export async function stockRoutes(app: FastifyInstance): Promise<void> {
  app.get("/stock", async () => {
    const rows = await prisma.stockLevel.findMany({ orderBy: { productId: "asc" } });
    const data: StockLevel[] = rows.map((row) => ({
      productId: row.productId,
      quantity: row.quantity,
      updatedAt: row.updatedAt.toISOString(),
    }));
    return { data };
  });

  app.get<{ Querystring: { productId?: string } }>("/stock/movements", async (req) => {
    const rows = await prisma.stockMovement.findMany({
      where: req.query.productId ? { productId: req.query.productId } : {},
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const data: StockMovement[] = rows.map((row) => ({
      id: row.id,
      productId: row.productId,
      delta: row.delta,
      reason: row.reason as StockMovementReason,
      orderRef: row.orderRef ?? undefined,
      createdAt: row.createdAt.toISOString(),
    }));
    return { data };
  });

  app.post<{ Body: RestockRequest }>(
    "/stock/restock",
    { schema: { body: restockBody } },
    async (req, reply) => {
      const level = await restock(req.body.productId, req.body.quantity);
      return reply.status(201).send({
        data: {
          productId: level.productId,
          quantity: level.quantity,
          updatedAt: level.updatedAt.toISOString(),
        },
      });
    },
  );
}
