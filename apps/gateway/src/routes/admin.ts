/**
 * Admin BFF: catalog CRUD passthrough, inventory management, and aggregate reads
 * that span services. The whole scope requires an ADMIN access token, verified
 * locally by the gateway (see lib/auth.ts). Login lives in routes/auth.ts.
 */
import type { FastifyInstance } from "fastify";
import {
  Role,
  type AdminStockRow,
  type Category,
  type Order,
  type Product,
  type ProductWithOptions,
  type SalesSummary,
  type StockLevel,
  type StockMovement,
} from "@pos/shared";
import { env } from "../env.js";
import { http } from "../lib/service-client.js";
import { requireRole } from "../lib/auth.js";

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.register(async (secured) => {
    secured.addHook("preHandler", requireRole(Role.ADMIN));

    // --- menu management (catalog passthrough) ---
    secured.get("/api/admin/categories", async () => ({
      data: await http.get<Category[]>(`${env.catalogUrl}/categories`),
    }));
    secured.post<{ Body: unknown }>("/api/admin/categories", async (req, reply) => {
      const created = await http.post<Category>(`${env.catalogUrl}/categories`, req.body);
      return reply.status(201).send({ data: created });
    });
    secured.get("/api/admin/products", async () => ({
      data: await http.get<ProductWithOptions[]>(
        `${env.catalogUrl}/products?includeInactive=true`,
      ),
    }));
    secured.post<{ Body: unknown }>("/api/admin/products", async (req, reply) => {
      const created = await http.post<Product>(`${env.catalogUrl}/products`, req.body);
      return reply.status(201).send({ data: created });
    });
    secured.patch<{ Params: { id: string }; Body: unknown }>(
      "/api/admin/products/:id",
      async (req) => ({
        data: await http.patch<Product>(
          `${env.catalogUrl}/products/${req.params.id}`,
          req.body,
        ),
      }),
    );
    secured.put<{ Params: { id: string }; Body: unknown }>(
      "/api/admin/products/:id/options",
      async (req) => ({
        data: await http.put<ProductWithOptions>(
          `${env.catalogUrl}/products/${req.params.id}/options`,
          req.body,
        ),
      }),
    );

    // --- inventory management (inventory ⋈ catalog thresholds) ---
    secured.get("/api/admin/stock", async () => {
      const [stock, products] = await Promise.all([
        http.get<StockLevel[]>(`${env.inventoryUrl}/stock`),
        http.get<ProductWithOptions[]>(`${env.catalogUrl}/products?includeInactive=true`),
      ]);
      const stockByProduct = new Map(stock.map((s) => [s.productId, s.quantity]));
      const rows: AdminStockRow[] = products.map((product) => {
        const quantity = stockByProduct.get(product.id) ?? 0;
        return {
          productId: product.id,
          name: product.name,
          quantity,
          lowStockThreshold: product.lowStockThreshold,
          lowStock: quantity <= product.lowStockThreshold,
        };
      });
      return { data: rows };
    });
    secured.post<{ Body: unknown }>("/api/admin/restock", async (req, reply) => {
      const level = await http.post<StockLevel>(
        `${env.inventoryUrl}/stock/restock`,
        req.body,
      );
      return reply.status(201).send({ data: level });
    });
    secured.get<{ Querystring: { productId?: string } }>(
      "/api/admin/stock/movements",
      async (req) => {
        const query = req.query.productId ? `?productId=${req.query.productId}` : "";
        return {
          data: await http.get<StockMovement[]>(
            `${env.inventoryUrl}/stock/movements${query}`,
          ),
        };
      },
    );

    // --- dashboard + order history (orders passthrough) ---
    secured.get("/api/admin/sales", async () => ({
      data: await http.get<SalesSummary>(`${env.ordersUrl}/stats/sales`),
    }));
    secured.get<{ Querystring: Record<string, string> }>(
      "/api/admin/orders",
      async (req) => {
        const query = new URLSearchParams(req.query).toString();
        return {
          data: await http.get<Order[]>(
            `${env.ordersUrl}/orders${query ? `?${query}` : ""}`,
          ),
        };
      },
    );
  });
}
