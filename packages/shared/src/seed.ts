/**
 * Canonical seed data for a Jollibee-style quick-service menu. IDs are fixed UUIDs so
 * the catalog seeder and inventory seeder stay in sync and idempotent: re-running a
 * seed upserts by these stable IDs rather than creating duplicates.
 *
 * Prices are PHP centavos (10500 === ₱105.00).
 */
import type { Category, Product, ProductOption, StockLevel } from "./dto.js";

// --- Category IDs ---
const CAT_CHICKEN = "11111111-1111-4111-8111-111111111101";
const CAT_BURGERS = "11111111-1111-4111-8111-111111111102";
const CAT_SPAGHETTI = "11111111-1111-4111-8111-111111111103";
const CAT_SIDES = "11111111-1111-4111-8111-111111111104";
const CAT_DRINKS = "11111111-1111-4111-8111-111111111105";
const CAT_DESSERTS = "11111111-1111-4111-8111-111111111106";

export const SEED_CATEGORIES: Category[] = [
  { id: CAT_CHICKEN, name: "Chicken", sortOrder: 1 },
  { id: CAT_BURGERS, name: "Burgers", sortOrder: 2 },
  { id: CAT_SPAGHETTI, name: "Spaghetti", sortOrder: 3 },
  { id: CAT_SIDES, name: "Sides", sortOrder: 4 },
  { id: CAT_DRINKS, name: "Drinks", sortOrder: 5 },
  { id: CAT_DESSERTS, name: "Desserts", sortOrder: 6 },
];

// --- Product IDs (stable; suffix is the seed index, 01–22) ---
const pid = (n: number) =>
  `22222222-2222-4222-8222-2222222222${n.toString().padStart(2, "0")}`;

const PROD_1PC_CHICKEN = pid(1);
const PROD_2PC_CHICKEN = pid(2);
const PROD_SPICY_CHICKEN = pid(3);
const PROD_CHICKEN_SANDWICH = pid(4);
const PROD_CLASSIC_BURGER = pid(5);
const PROD_CHEESEBURGER = pid(6);
const PROD_BACON_CHEESEBURGER = pid(7);
const PROD_DOUBLE_BURGER = pid(8);
const PROD_SPAGHETTI_SOLO = pid(9);
const PROD_SPAGHETTI_CHICKEN = pid(10);
const PROD_SPAGHETTI_FAMILY = pid(11);
const PROD_FRIES_REGULAR = pid(12);
const PROD_FRIES_LARGE = pid(13);
const PROD_PLAIN_RICE = pid(14);
const PROD_GRAVY = pid(15);
const PROD_SOFT_DRINK = pid(16);
const PROD_ICED_TEA = pid(17);
const PROD_BOTTLED_WATER = pid(18);
const PROD_COFFEE = pid(19);
const PROD_CHOCO_SUNDAE = pid(20);
const PROD_MANGO_PIE = pid(21);
const PROD_ICE_CREAM_CONE = pid(22);

type SeedProductInput = Omit<Product, "active" | "lowStockThreshold"> &
  Partial<Pick<Product, "active" | "lowStockThreshold">>;

const p = (input: SeedProductInput): Product => ({
  active: true,
  lowStockThreshold: 10,
  ...input,
});

export const SEED_PRODUCTS: Product[] = [
  // Chicken
  p({ id: PROD_1PC_CHICKEN, categoryId: CAT_CHICKEN, name: "1-pc Fried Chicken w/ Rice", priceCents: 10500, imageColor: "#C62828" }),
  p({ id: PROD_2PC_CHICKEN, categoryId: CAT_CHICKEN, name: "2-pc Fried Chicken w/ Rice", priceCents: 19500, imageColor: "#AD1457" }),
  p({ id: PROD_SPICY_CHICKEN, categoryId: CAT_CHICKEN, name: "Spicy Chicken w/ Rice", priceCents: 11500, imageColor: "#D84315" }),
  p({ id: PROD_CHICKEN_SANDWICH, categoryId: CAT_CHICKEN, name: "Chicken Sandwich", priceCents: 7500, imageColor: "#EF6C00" }),
  // Burgers
  p({ id: PROD_CLASSIC_BURGER, categoryId: CAT_BURGERS, name: "Classic Burger", priceCents: 4500, imageColor: "#6D4C41" }),
  p({ id: PROD_CHEESEBURGER, categoryId: CAT_BURGERS, name: "Cheeseburger", priceCents: 5900, imageColor: "#F9A825" }),
  p({ id: PROD_BACON_CHEESEBURGER, categoryId: CAT_BURGERS, name: "Bacon Cheeseburger", priceCents: 9900, imageColor: "#8D6E63" }),
  p({ id: PROD_DOUBLE_BURGER, categoryId: CAT_BURGERS, name: "Double Patty Burger", priceCents: 11900, imageColor: "#5D4037" }),
  // Spaghetti
  p({ id: PROD_SPAGHETTI_SOLO, categoryId: CAT_SPAGHETTI, name: "Sweet-Style Spaghetti", priceCents: 6500, imageColor: "#E53935" }),
  p({ id: PROD_SPAGHETTI_CHICKEN, categoryId: CAT_SPAGHETTI, name: "Spaghetti w/ 1-pc Chicken", priceCents: 14000, imageColor: "#B71C1C" }),
  p({ id: PROD_SPAGHETTI_FAMILY, categoryId: CAT_SPAGHETTI, name: "Family Pan Spaghetti", priceCents: 25000, imageColor: "#F4511E" }),
  // Sides
  p({ id: PROD_FRIES_REGULAR, categoryId: CAT_SIDES, name: "Regular Fries", priceCents: 4500, imageColor: "#FBC02D" }),
  p({ id: PROD_FRIES_LARGE, categoryId: CAT_SIDES, name: "Large Fries", priceCents: 7500, imageColor: "#F57F17" }),
  p({ id: PROD_PLAIN_RICE, categoryId: CAT_SIDES, name: "Plain Rice", priceCents: 2500, imageColor: "#ECEFF1", lowStockThreshold: 20 }),
  p({ id: PROD_GRAVY, categoryId: CAT_SIDES, name: "Gravy Cup", priceCents: 1500, imageColor: "#795548" }),
  // Drinks
  p({ id: PROD_SOFT_DRINK, categoryId: CAT_DRINKS, name: "Soft Drink", priceCents: 3900, imageColor: "#1565C0" }),
  p({ id: PROD_ICED_TEA, categoryId: CAT_DRINKS, name: "Iced Tea", priceCents: 4500, imageColor: "#00897B" }),
  p({ id: PROD_BOTTLED_WATER, categoryId: CAT_DRINKS, name: "Bottled Water", priceCents: 2500, imageColor: "#4FC3F7" }),
  p({ id: PROD_COFFEE, categoryId: CAT_DRINKS, name: "Brewed Coffee", priceCents: 4900, imageColor: "#3E2723" }),
  // Desserts
  p({ id: PROD_CHOCO_SUNDAE, categoryId: CAT_DESSERTS, name: "Chocolate Sundae", priceCents: 3900, imageColor: "#4E342E" }),
  p({ id: PROD_MANGO_PIE, categoryId: CAT_DESSERTS, name: "Mango Pie", priceCents: 4500, imageColor: "#FFB300" }),
  p({ id: PROD_ICE_CREAM_CONE, categoryId: CAT_DESSERTS, name: "Ice Cream Cone", priceCents: 2500, imageColor: "#F8BBD0" }),
];

/** Option groups: drink sizes on fountain drinks, extra rice on chicken meals. */
export const SEED_OPTIONS: ProductOption[] = [
  {
    id: "33333333-3333-4333-8333-333333333301",
    productId: PROD_SOFT_DRINK,
    name: "Drink Size",
    choices: [
      { id: "size-regular", label: "Regular", priceDeltaCents: 0 },
      { id: "size-medium", label: "Medium", priceDeltaCents: 1000 },
      { id: "size-large", label: "Large", priceDeltaCents: 2000 },
    ],
  },
  {
    id: "33333333-3333-4333-8333-333333333302",
    productId: PROD_ICED_TEA,
    name: "Drink Size",
    choices: [
      { id: "size-regular", label: "Regular", priceDeltaCents: 0 },
      { id: "size-medium", label: "Medium", priceDeltaCents: 1000 },
      { id: "size-large", label: "Large", priceDeltaCents: 2000 },
    ],
  },
  {
    id: "33333333-3333-4333-8333-333333333303",
    productId: PROD_1PC_CHICKEN,
    name: "Extra Rice",
    choices: [
      { id: "rice-none", label: "No Extra Rice", priceDeltaCents: 0 },
      { id: "rice-one", label: "+1 Rice", priceDeltaCents: 2500 },
    ],
  },
  {
    id: "33333333-3333-4333-8333-333333333304",
    productId: PROD_2PC_CHICKEN,
    name: "Extra Rice",
    choices: [
      { id: "rice-none", label: "No Extra Rice", priceDeltaCents: 0 },
      { id: "rice-one", label: "+1 Rice", priceDeltaCents: 2500 },
    ],
  },
];

/**
 * Initial on-hand quantity per product: deterministic values in the 25–100 range
 * (varies by seed index so low-stock behavior is easy to demo).
 */
export const SEED_STOCK: StockLevel[] = SEED_PRODUCTS.map((product, i) => ({
  productId: product.id,
  quantity: 25 + ((i * 17) % 76),
  updatedAt: "1970-01-01T00:00:00.000Z",
}));
