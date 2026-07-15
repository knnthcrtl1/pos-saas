/**
 * Idempotent catalog seed: upserts the canonical menu from @pos/shared by stable IDs.
 * Safe to re-run; admin edits to seeded rows are overwritten (documented MVP behavior).
 */
import "./env.js";
import { SEED_CATEGORIES, SEED_OPTIONS, SEED_PRODUCTS } from "@pos/shared";
import { Prisma } from "./generated/prisma/client.js";
import { prisma } from "./db/client.js";

for (const category of SEED_CATEGORIES) {
  await prisma.category.upsert({
    where: { id: category.id },
    update: { name: category.name, sortOrder: category.sortOrder },
    create: category,
  });
}

for (const product of SEED_PRODUCTS) {
  const { id, ...fields } = product;
  await prisma.product.upsert({
    where: { id },
    update: fields,
    create: product,
  });
}

for (const option of SEED_OPTIONS) {
  const { id, choices, ...fields } = option;
  const choicesJson = choices as unknown as Prisma.InputJsonValue;
  await prisma.productOption.upsert({
    where: { id },
    update: { ...fields, choices: choicesJson },
    create: { id, ...fields, choices: choicesJson },
  });
}

console.log(
  `Catalog seeded: ${SEED_CATEGORIES.length} categories, ${SEED_PRODUCTS.length} products, ${SEED_OPTIONS.length} option groups.`,
);
await prisma.$disconnect();
