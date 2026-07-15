/** Kiosk menu: catalog products ⋈ inventory stock — the one read the kiosk needs. */
import type { FastifyInstance } from "fastify";
import type {
  Category,
  MenuProduct,
  ProductWithOptions,
  StockLevel,
} from "@pos/shared";
import { env } from "../env.js";
import { http } from "../lib/service-client.js";

export async function menuRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/menu", async () => {
    const [categories, products, stock] = await Promise.all([
      http.get<Category[]>(`${env.catalogUrl}/categories`),
      http.get<ProductWithOptions[]>(`${env.catalogUrl}/products`),
      http.get<StockLevel[]>(`${env.inventoryUrl}/stock`),
    ]);

    const stockByProduct = new Map(stock.map((s) => [s.productId, s.quantity]));
    const withAvailability: MenuProduct[] = products.map((product) => {
      const quantity = stockByProduct.get(product.id) ?? 0;
      return { ...product, stockQuantity: quantity, available: product.active && quantity > 0 };
    });

    const data = categories
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((category) => ({
        category,
        products: withAvailability.filter((p) => p.categoryId === category.id),
      }))
      .filter((group) => group.products.length > 0);

    return { data };
  });
}
