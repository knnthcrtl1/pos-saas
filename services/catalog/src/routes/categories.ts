import type { FastifyInstance } from "fastify";
import { prisma } from "../db/client.js";
import { toCategory } from "../lib/mappers.js";

const categoryBody = {
  type: "object",
  required: ["name"],
  additionalProperties: false,
  properties: {
    name: { type: "string", minLength: 1, maxLength: 80 },
    sortOrder: { type: "integer", minimum: 0 },
  },
} as const;

export async function categoryRoutes(app: FastifyInstance): Promise<void> {
  app.get("/categories", async () => {
    const rows = await prisma.category.findMany({ orderBy: { sortOrder: "asc" } });
    return { data: rows.map(toCategory) };
  });

  app.post<{ Body: { name: string; sortOrder?: number } }>(
    "/categories",
    { schema: { body: categoryBody } },
    async (req, reply) => {
      const row = await prisma.category.create({
        data: { name: req.body.name, sortOrder: req.body.sortOrder ?? 0 },
      });
      return reply.status(201).send({ data: toCategory(row) });
    },
  );

  app.patch<{ Params: { id: string }; Body: { name?: string; sortOrder?: number } }>(
    "/categories/:id",
    { schema: { body: { ...categoryBody, required: [] } } },
    async (req, reply) => {
      const existing = await prisma.category.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        return reply
          .status(404)
          .send({ error: { code: "NOT_FOUND", message: "Category not found" } });
      }
      const row = await prisma.category.update({
        where: { id: req.params.id },
        data: req.body,
      });
      return { data: toCategory(row) };
    },
  );
}
