import type { FastifyInstance } from "fastify";
import type { CreateProductRequest, OptionChoice, UpdateProductRequest } from "@pos/shared";
import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../db/client.js";
import { toProductWithOptions } from "../lib/mappers.js";

const productProps = {
  categoryId: { type: "string", minLength: 1 },
  name: { type: "string", minLength: 1, maxLength: 120 },
  priceCents: { type: "integer", minimum: 0 },
  imageColor: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
  lowStockThreshold: { type: "integer", minimum: 0 },
  active: { type: "boolean" },
} as const;

const createProductBody = {
  type: "object",
  required: ["categoryId", "name", "priceCents", "imageColor"],
  additionalProperties: false,
  properties: productProps,
} as const;

const updateProductBody = {
  type: "object",
  additionalProperties: false,
  properties: productProps,
} as const;

/** Option groups are replaced wholesale — simplest correct admin editing model. */
const replaceOptionsBody = {
  type: "object",
  required: ["options"],
  additionalProperties: false,
  properties: {
    options: {
      type: "array",
      items: {
        type: "object",
        required: ["name", "choices"],
        additionalProperties: false,
        properties: {
          name: { type: "string", minLength: 1, maxLength: 80 },
          choices: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              required: ["id", "label", "priceDeltaCents"],
              additionalProperties: false,
              properties: {
                id: { type: "string", minLength: 1 },
                label: { type: "string", minLength: 1, maxLength: 80 },
                priceDeltaCents: { type: "integer", minimum: 0 },
              },
            },
          },
        },
      },
    },
  },
} as const;

export async function productRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { includeInactive?: string } }>("/products", async (req) => {
    const includeInactive = req.query.includeInactive === "true";
    const rows = await prisma.product.findMany({
      where: includeInactive ? {} : { active: true },
      include: { options: true },
      orderBy: { name: "asc" },
    });
    return { data: rows.map(toProductWithOptions) };
  });

  app.get<{ Params: { id: string } }>("/products/:id", async (req, reply) => {
    const row = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { options: true },
    });
    if (!row) {
      return reply
        .status(404)
        .send({ error: { code: "NOT_FOUND", message: "Product not found" } });
    }
    return { data: toProductWithOptions(row) };
  });

  app.post<{ Body: CreateProductRequest }>(
    "/products",
    { schema: { body: createProductBody } },
    async (req, reply) => {
      const category = await prisma.category.findUnique({
        where: { id: req.body.categoryId },
      });
      if (!category) {
        return reply
          .status(400)
          .send({ error: { code: "BAD_CATEGORY", message: "categoryId does not exist" } });
      }
      const row = await prisma.product.create({
        data: { ...req.body },
        include: { options: true },
      });
      return reply.status(201).send({ data: toProductWithOptions(row) });
    },
  );

  app.patch<{ Params: { id: string }; Body: UpdateProductRequest }>(
    "/products/:id",
    { schema: { body: updateProductBody } },
    async (req, reply) => {
      const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        return reply
          .status(404)
          .send({ error: { code: "NOT_FOUND", message: "Product not found" } });
      }
      const row = await prisma.product.update({
        where: { id: req.params.id },
        data: req.body,
        include: { options: true },
      });
      return { data: toProductWithOptions(row) };
    },
  );

  app.put<{
    Params: { id: string };
    Body: { options: { name: string; choices: OptionChoice[] }[] };
  }>(
    "/products/:id/options",
    { schema: { body: replaceOptionsBody } },
    async (req, reply) => {
      const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        return reply
          .status(404)
          .send({ error: { code: "NOT_FOUND", message: "Product not found" } });
      }
      const row = await prisma.$transaction(async (tx) => {
        await tx.productOption.deleteMany({ where: { productId: req.params.id } });
        for (const option of req.body.options) {
          await tx.productOption.create({
            data: {
              productId: req.params.id,
              name: option.name,
              choices: option.choices as unknown as Prisma.InputJsonValue,
            },
          });
        }
        return tx.product.findUniqueOrThrow({
          where: { id: req.params.id },
          include: { options: true },
        });
      });
      return { data: toProductWithOptions(row) };
    },
  );
}
