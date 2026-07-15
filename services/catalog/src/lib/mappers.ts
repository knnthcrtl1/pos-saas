/** Prisma rows → wire DTOs from @pos/shared (JSON columns get their real types back). */
import type {
  Category as CategoryRow,
  Product as ProductRow,
  ProductOption as OptionRow,
} from "../generated/prisma/client.js";
import type { Category, OptionChoice, Product, ProductOption } from "@pos/shared";
import type { ProductWithOptions } from "@pos/shared";

export function toCategory(row: CategoryRow): Category {
  return { id: row.id, name: row.name, sortOrder: row.sortOrder };
}

export function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    categoryId: row.categoryId,
    name: row.name,
    priceCents: row.priceCents,
    active: row.active,
    imageColor: row.imageColor,
    lowStockThreshold: row.lowStockThreshold,
  };
}

export function toOption(row: OptionRow): ProductOption {
  return {
    id: row.id,
    productId: row.productId,
    name: row.name,
    choices: row.choices as unknown as OptionChoice[],
  };
}

export function toProductWithOptions(
  row: ProductRow & { options: OptionRow[] },
): ProductWithOptions {
  return { ...toProduct(row), options: row.options.map(toOption) };
}
