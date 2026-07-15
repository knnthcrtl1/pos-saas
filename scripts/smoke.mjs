/**
 * End-to-end smoke test. Requires the full stack running (pnpm dev) with
 * migrated + seeded databases.
 *
 * Happy path:  card order → order.paid → stock deducted → PREPARING → READY →
 *              COMPLETED → dashboard reflects the sale.
 * Failure path: drain one product to 0 → next order lands in NEEDS_ATTENTION.
 * Void path:   void a PREPARING order → stock restored.
 */
const GATEWAY = process.env.GATEWAY_URL ?? "http://localhost:8080";
const ADMIN = { authorization: "Bearer pos-admin-token" };

let failures = 0;

function ok(name, condition, detail = "") {
  const mark = condition ? "PASS" : "FAIL";
  if (!condition) failures += 1;
  console.log(`  [${mark}] ${name}${detail ? ` — ${detail}` : ""}`);
}

async function call(path, { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(`${GATEWAY}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.error) {
    const message = json?.error?.message ?? `HTTP ${res.status}`;
    throw new Error(`${method} ${path}: ${message}`);
  }
  return json.data;
}

async function waitForStatus(orderId, statuses, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let last = "?";
  while (Date.now() < deadline) {
    const order = await call(`/api/orders/${orderId}`);
    last = order.status;
    if (statuses.includes(order.status)) return order;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`order ${orderId} stuck in ${last}, wanted ${statuses.join("/")}`);
}

async function stockOf(productId) {
  const rows = await call("/api/admin/stock", { headers: ADMIN });
  return rows.find((r) => r.productId === productId)?.quantity ?? 0;
}

console.log("Smoke test against", GATEWAY);

// --- 0. health ---
const menu = await call("/api/menu");
ok("menu loads with categories", menu.length >= 1);
const products = menu.flatMap((g) => g.products).filter((p) => p.available);
ok("available products exist", products.length >= 1);

// Pick a product not used by the failure path so the two tests don't interfere.
const happyProduct = products[0];
const drainProduct = products.find((p) => p.id !== happyProduct.id) ?? happyProduct;

// --- 1. happy path ---
console.log("\nHappy path:");
const stockBefore = await stockOf(happyProduct.id);
const order = await call("/api/orders", {
  method: "POST",
  body: {
    type: "DINE_IN",
    paymentMethod: "CARD", // simulated instant payment → order.paid immediately
    items: [{ productId: happyProduct.id, quantity: 2 }],
  },
});
ok("order created with daily number", /^\d{3,}$/.test(order.orderNumber), `#${order.orderNumber}`);

const preparing = await waitForStatus(order.id, ["PREPARING"]);
ok("saga: PAID → PREPARING via inventory.deducted", preparing.status === "PREPARING");

const stockAfter = await stockOf(happyProduct.id);
ok("stock deducted by 2", stockAfter === stockBefore - 2, `${stockBefore} → ${stockAfter}`);

await call(`/api/orders/${order.id}/status`, { method: "POST", body: { status: "READY" } });
await call(`/api/orders/${order.id}/status`, { method: "POST", body: { status: "COMPLETED" } });
const done = await call(`/api/orders/${order.id}`);
ok("kitchen flow READY → COMPLETED", done.status === "COMPLETED");

const sales = await call("/api/admin/sales", { headers: ADMIN });
ok("dashboard counts the sale", sales.todayTotalCents >= order.totalCents && sales.todayOrderCount >= 1);

// --- 2. void path (restores stock) ---
console.log("\nVoid path:");
const voidOrder = await call("/api/orders", {
  method: "POST",
  body: { type: "TAKE_OUT", paymentMethod: "CARD", items: [{ productId: happyProduct.id, quantity: 1 }] },
});
await waitForStatus(voidOrder.id, ["PREPARING"]);
const beforeVoid = await stockOf(happyProduct.id);
await call(`/api/orders/${voidOrder.id}/void`, {
  method: "POST",
  body: { reason: "smoke test void" },
});
// stock restore is async via order.voided → inventory.restored
let restored = false;
for (let i = 0; i < 20 && !restored; i++) {
  await new Promise((r) => setTimeout(r, 500));
  restored = (await stockOf(happyProduct.id)) === beforeVoid + 1;
}
ok("void restores stock via events", restored);

// --- 3. failure path (NEEDS_ATTENTION) ---
console.log("\nFailure path:");
let remaining = await stockOf(drainProduct.id);
ok("drain product has stock to drain", remaining > 0, `${drainProduct.name}: ${remaining}`);
while (remaining > 0) {
  const qty = Math.min(20, remaining);
  const drain = await call("/api/orders", {
    method: "POST",
    body: { type: "TAKE_OUT", paymentMethod: "CARD", items: [{ productId: drainProduct.id, quantity: qty }] },
  });
  await waitForStatus(drain.id, ["PREPARING", "NEEDS_ATTENTION"]);
  remaining = await stockOf(drainProduct.id);
}
ok("product drained to 0", remaining === 0);

const failing = await call("/api/orders", {
  method: "POST",
  body: { type: "TAKE_OUT", paymentMethod: "CARD", items: [{ productId: drainProduct.id, quantity: 1 }] },
});
const flagged = await waitForStatus(failing.id, ["NEEDS_ATTENTION"]);
ok("insufficient stock → NEEDS_ATTENTION", flagged.status === "NEEDS_ATTENTION");

const menuAfter = await call("/api/menu");
const drainedTile = menuAfter.flatMap((g) => g.products).find((p) => p.id === drainProduct.id);
ok("kiosk shows product Unavailable at 0 stock", drainedTile?.available === false);

// restock so the demo data stays usable
await call("/api/admin/restock", {
  method: "POST",
  headers: ADMIN,
  body: { productId: drainProduct.id, quantity: 50 },
});
console.log(`\n(restocked ${drainProduct.name} +50 to leave demo data healthy)`);

console.log(failures === 0 ? "\nALL SMOKE TESTS PASSED" : `\n${failures} SMOKE TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
