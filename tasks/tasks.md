Auth + employees + roles → new services/identity (:3004, pos_identity).
A user is an employee, so one service owns User, Role, and Session/refresh tokens. It issues short-lived signed JWTs; the gateway verifies the signature locally on every request (no round-trip per call) and injects the identity + role, then enforces which roles reach which routes. This keeps your "gateway owns no DB" invariant true — identity stores credentials, gateway just checks the ticket.

SC/PWD + VAT math → packages/shared (pure functions, next to money.ts).
This is the sequenced computation — VAT-exempt first, then 20% off the exempt amount — and it must be identical everywhere it's used, so it belongs in shared as pure, unit-testable functions operating on Cents. orders imports it; nobody reimplements it.

Sales journal + receipts + X/Z readings → services/orders (pos_orders).
The authoritative sale record already lives here, so this is where the immutable, gap-free sales journal goes — a new append-only table with sequential receipt numbers, generated exactly like your OrderCounter does daily order numbers, at the moment an order reaches PAID. The VAT breakdown and discount lines are captured onto it then. X/Z readings are just aggregate queries over sales in a time window — a local query, no cross-DB read. Order/OrderItem gain discount fields (SC/PWD id, name, discount cents) since the cashier applies them at payment.

Shift management + cash reconciliation → also services/orders.
A Z-reading is "sum the sales in this shift's window," and sales are orders — so putting Shift (openedBy employeeId snapshot, openingFloat, closedAt, countedCash, expected, variance) in pos_orders keeps that a local query. It references the employee by snapshot (id + name copied in), same trick you use for product name/price, so orders still never reads identity's DB.

QR Order & Pay → mostly apps/web + apps/gateway, tiny orders change.
Reuse the kiosk flow. Order gains an optional channel (KIOSK / CASHIER / QR) and tableLabel. A per-table QR encodes a table id that opens a mobile route (/t/:tableId) scoped to the kiosk flow. Inventory needs zero changes — discounts and channels are money/metadata, deduction is still by quantity.

Nothing changes in catalog or inventory for any of this except that inventory stays blissfully unaware, which is the point.

Task list

Phase 1 — Identity & auth (unblocks everything else)

New services/identity (:3004, pos_identity): User, Role, Session, Prisma schema + migration
Password hashing (argon2), login issuing short-lived JWT + refresh token
Gateway middleware: verify JWT locally, inject { userId, role }, role-guard routes per screen
Replace the admin/admin123 stub; seed a real admin + one cashier + one kitchen user
Nuxt: real login, store token, role-aware navigation

Phase 2 — Money correctness (foundation for receipts)

packages/shared: pure computeLineVat(), applyScPwdDiscount() (VAT-exempt → 20%), computeOrderTotals() returning the full VAT breakdown — all in centavos
Unit tests for the math (this is the highest-value test surface you have)
orders: add discount fields to Order/OrderItem; wire computeOrderTotals() into createOrder() and payment
Cashier UI: SC/PWD entry (id + name), exclusions flagged (alcohol/tobacco)

Phase 3 — BIR-shaped receipts & readings

orders: append-only SalesReceipt journal with sequential gap-free receiptNumber, VAT breakdown, discount detail, generated on PAID
orders: X-reading (mid-shift) and Z-reading (end-of-day) aggregate queries
Gateway routes: GET /api/orders/:id/receipt, GET /api/readings/x|z
Nuxt: printable/digital receipt view with the required breakdown

Phase 4 — Shifts & cash reconciliation

orders: Shift table (employee snapshot, opening float, close counts, variance)
Open shift / close shift endpoints; Z-reading fires on close
Gateway routes + Nuxt open/close screens with expected-vs-actual and variance flag

Phase 5 — QR Order & Pay

orders: channel + tableLabel on Order
Mobile Nuxt route /t/:tableId reusing the kiosk flow, scoped to a table
Gateway: generate/resolve table QR tokens
"Pay at counter" or payment stub for the QR path
