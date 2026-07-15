# How This System Works — A Walkthrough for Frontend Developers

This doc explains the whole POS system end to end: what each piece does, how the
services talk to each other, how the event/subscribe stuff works, and what could
be improved. It assumes you're comfortable with frontend concepts (components,
props, events, `fetch`) and uses those as analogies. Every claim links to a real
file so you can open the code and follow along.

---

## 1. The big picture

As a frontend dev you know this flow: **UI → `fetch()` → API → JSON back**.
This system is that, except the "API" is actually **five separate Node.js
programs** running at the same time, each with its own job:

```mermaid
flowchart TB
    Browser["🖥 Browser<br/>(kiosk / cashier / kitchen / serving / admin)"]

    subgraph apps ["apps/ — no databases"]
        Web["apps/web<br/>Next.js UI<br/>:3000"]
        Gateway["apps/gateway<br/>BFF / front door<br/>:8080"]
    end

    subgraph services ["services/ — one database each"]
        Catalog["services/catalog<br/>:3001"]
        Inventory["services/inventory<br/>:3002"]
        Orders["services/orders<br/>:3003"]
    end

    DBCat[("pos_catalog")]
    DBInv[("pos_inventory")]
    DBOrd[("pos_orders")]
    Bus[("pos_bus<br/>event channel")]

    Browser --> Web
    Web -- "fetch() — the ONLY thing web talks to" --> Gateway
    Gateway -- REST --> Catalog
    Gateway -- REST --> Inventory
    Gateway -- REST --> Orders
    Catalog --- DBCat
    Inventory --- DBInv
    Orders --- DBOrd
    Orders <-. "events (pub/sub)" .-> Bus
    Inventory <-. "events (pub/sub)" .-> Bus
```

### Why split it into microservices at all?

Think of each service like a **React component with private state**. A component
never reaches into another component's `useState` — it communicates through
props and callbacks. Same rule here:

- Each service **owns its own Postgres database** and is the only program
  allowed to touch it. `orders` can never run a SQL query against the catalog
  database, ever.
- When a service needs another service's data **right now**, it asks over HTTP
  (REST), and the gateway usually does that asking.
- When a service needs to tell others "**something happened**" (an order was
  paid), it publishes an **event**, and whoever cares subscribes to it — exactly
  like `element.dispatchEvent` / `addEventListener`, but between separate
  processes.

This buys independence: you can restart, rewrite, or scale one service without
touching the others, and a bug in one can't corrupt another's data.

---

## 2. The cast of characters

### `apps/web` — the UI (Next.js 15, React 19, Tailwind)

Five screens, one per role, all under [`apps/web/src/app/`](../apps/web/src/app/):

| Page | Who uses it | What it does |
| --- | --- | --- |
| `kiosk/` | Customers | Browse menu, build a cart, place & "pay" an order |
| `cashier/` | Cashier | Mark cash orders paid, handle problem orders, void, walk-up sales |
| `kitchen/` | Kitchen staff | See PREPARING orders, mark them READY / COMPLETED |
| `serving/` | Wall display | Big "Now Serving #042" board |
| `admin/` | Manager | Menu CRUD, restocking, sales stats (login required) |

Two important rules:

1. **The web app only ever calls the gateway.** All requests go through
   [`apps/web/src/lib/api.ts`](../apps/web/src/lib/api.ts), which points at
   `http://localhost:8080`. The web app doesn't even know the three services exist.
2. **"Live" updates are polling, not push.** There are no websockets. Every
   screen re-fetches on a timer (default every 3 seconds) via
   [`apps/web/src/lib/usePolling.ts`](../apps/web/src/lib/usePolling.ts). When the
   kitchen marks an order READY, the serving board sees it on its next poll.

### `apps/gateway` — the front door (a "BFF")

BFF stands for **Backend For Frontend**: a thin server whose only job is to be
the single, convenient API for the UI. It owns **no database**. It does three
things:

- **Routes** requests to the right service (`/api/orders/*` → orders service, etc.).
- **Composes** data from multiple services into one response, so the UI doesn't
  have to make 3 calls and join them itself. Example:
  [`apps/gateway/src/routes/menu.ts`](../apps/gateway/src/routes/menu.ts) fetches
  products from catalog *and* stock from inventory in parallel, then merges them
  into one menu where each item has an `available` flag.
- **Normalizes errors.** Every response in the whole system — success or failure —
  uses the same envelope: `{ data: ... }` or `{ error: { code, message } }`
  (see [`apps/gateway/src/server.ts`](../apps/gateway/src/server.ts) and
  [`apps/gateway/src/lib/service-client.ts`](../apps/gateway/src/lib/service-client.ts)).
  If a service is down, the gateway returns a clean `502 UPSTREAM_DOWN` instead
  of a hang or a raw stack trace.

### `services/catalog` — what's on the menu (:3001, DB `pos_catalog`)

Owns `Category`, `Product`, `ProductOption` (e.g., "Size: Regular / Large +₱20").
Pure REST — it doesn't publish or subscribe to any events. Endpoints in
[`services/catalog/src/routes/`](../services/catalog/src/routes/).

### `services/inventory` — how many are left (:3002, DB `pos_inventory`)

Owns `StockLevel` (current quantity per product) and `StockMovement` (an
append-only log of every change: `SALE`, `RESTOCK`, `VOID_RESTORE`). Stock
levels drop via **events**, not HTTP — there is deliberately no
"POST /stock/deduct" endpoint. Core logic in
[`services/inventory/src/lib/stock-service.ts`](../services/inventory/src/lib/stock-service.ts).

### `services/orders` — the lifecycle brain (:3003, DB `pos_orders`)

Owns `Order`, `OrderItem`, and `OrderCounter` (the daily `#001, #002…` numbers).
All status changes funnel through
[`services/orders/src/lib/order-service.ts`](../services/orders/src/lib/order-service.ts),
which validates every transition against a `TRANSITIONS` table so nothing —
not the UI, not an event handler — can put an order into an illegal state.

### `packages/shared` — the contracts

The single source of truth for types that cross the wire:
event shapes ([`packages/shared/src/events.ts`](../packages/shared/src/events.ts)),
enums, DTOs, and money helpers. **Money is always integer centavos** (`Cents`
type) — never floats, never `19.99`. `₱120.50` is stored, transmitted, and
computed as `12050`, and only becomes "₱120.50" at render time via `formatMoney()`
([`packages/shared/src/money.ts`](../packages/shared/src/money.ts)). This avoids
the classic `0.1 + 0.2 = 0.30000000000000004` bug in anything that touches money.

### `packages/event-bus` — the messenger

A tiny library ([`packages/event-bus/src/index.ts`](../packages/event-bus/src/index.ts))
with a 3-method interface:

```ts
interface EventBus {
  publish(event: DomainEvent): Promise<void>;
  subscribe(handler: EventHandler): Promise<void>;
  close(): Promise<void>;
}
```

The current implementation uses a Postgres trick called **LISTEN/NOTIFY** on a
dedicated broker database (`pos_bus`): publishing runs
`SELECT pg_notify('pos_events', '<json>')`, and each subscriber holds an open
connection running `LISTEN pos_events` — Postgres pushes every notification to
it instantly. It's a real-time pub/sub channel, like a `BroadcastChannel`
between browser tabs, except between server processes. Because services only
depend on the `EventBus` interface, the transport could be swapped for
Redis/RabbitMQ later without touching any service code.

---

## 3. Flow #1: Loading the menu (plain REST, no events)

The simple case first — this is how services talk when data is needed *right now*.

1. The kiosk page mounts and calls `api.menu()` →
   `GET http://localhost:8080/api/menu` (and re-polls it every 3s so sold-out
   items flip to "Unavailable" in near-real-time).
2. The gateway ([`routes/menu.ts`](../apps/gateway/src/routes/menu.ts)) fans out
   **in parallel** (`Promise.all`):
   - `GET :3001/categories` and `GET :3001/products` → catalog service → `pos_catalog`
   - `GET :3002/stock` → inventory service → `pos_inventory`
3. The gateway joins the results by `productId` and computes
   `available = product.active && stock.quantity > 0`, grouping items by category.
4. One tidy JSON envelope goes back to the browser; React renders it.

Notice who did the joining: **the gateway**, not the UI and not a cross-database
SQL join (which is forbidden). That's the BFF earning its keep.

---

## 4. Flow #2: The life of an order (the event-driven saga)

This is the heart of the system. When an order is paid, **stock has to go down** —
but orders and inventory are separate programs with separate databases, so
there's no single transaction that can do both. Instead they run a **saga**: a
conversation of events where each side does its own local transaction and tells
the other what happened.

```mermaid
sequenceDiagram
    participant W as Web (kiosk/cashier)
    participant G as Gateway :8080
    participant C as Catalog :3001
    participant O as Orders :3003
    participant B as Event bus (pos_events)
    participant I as Inventory :3002

    W->>G: POST /api/orders { productIds, qty, CASH|CARD }
    G->>C: GET /products
    C-->>G: products (names, prices)
    Note over G: snapshot: copy name + price<br/>into the order lines
    G->>O: POST /orders (snapshotted lines)
    O->>O: tx: next order number,<br/>create Order + OrderItems
    O-->>W: 201 — order #042

    Note over W,O: CASH: cashier clicks "Mark Paid" →<br/>POST /api/orders/:id/pay. CARD: born PAID.

    O->>B: publish order.paid { orderId, items }
    B-->>I: order.paid
    I->>I: tx: check processed_events,<br/>deduct ALL lines or NONE,<br/>write SALE movements
    alt enough stock
        I->>B: publish inventory.deducted
        B-->>O: inventory.deducted
        O->>O: tx: PAID → PREPARING
    else not enough stock
        I->>B: publish inventory.deduction_failed { shortfalls }
        B-->>O: inventory.deduction_failed
        O->>O: tx: PAID → NEEDS_ATTENTION
    end

    Note over W: kitchen advances PREPARING → READY → COMPLETED<br/>(plain REST, no events)
```

Step by step, with the actual files:

1. **Place the order.** The kiosk sends just product IDs and quantities. The
   gateway ([`apps/gateway/src/routes/orders.ts`](../apps/gateway/src/routes/orders.ts),
   `composeSnapshot()`) looks up each product in catalog and **copies the current
   name and price into the order** (`nameSnapshot`, `priceSnapshotCents`).
   Why? So if the manager renames "Burger" or raises its price tomorrow, old
   receipts still show what the customer actually bought. This is also what lets
   the orders service never read catalog's database.
2. **Create it.** The orders service (`createOrder()` in
   [`order-service.ts`](../services/orders/src/lib/order-service.ts)) recomputes
   all totals server-side (never trust the client with money math), grabs the
   next daily order number, and creates the order **in one database transaction**.
   CASH orders start as `PENDING_PAYMENT`; CARD is simulated instant payment, so
   those are born `PAID`.
3. **Pay → publish.** When the order becomes PAID (immediately for CARD, or when
   the cashier clicks "Mark Paid" for CASH), the orders route calls
   `publishOrderPaid()` ([`services/orders/src/events/publishers.ts`](../services/orders/src/events/publishers.ts)).
   That builds an **envelope** via `makeEnvelope()`:

   ```json
   {
     "eventId": "6f1c…-uuid",
     "type": "order.paid",
     "occurredAt": "2026-07-15T09:30:00.000Z",
     "payload": { "orderId": "…", "items": [{ "productId": "…", "quantity": 2 }] }
   }
   ```

   and `bus.publish()` shouts it into the `pos_events` channel. The orders
   service **does not wait** for inventory and doesn't know who's listening —
   fire and forget, exactly like dispatching a DOM event.
4. **Inventory hears it.** At startup, inventory registered a subscriber
   ([`services/inventory/src/events/subscribers.ts`](../services/inventory/src/events/subscribers.ts))
   that narrows each incoming event with `isEvent(event, EventType.ORDER_PAID)` —
   a type guard, the pub/sub equivalent of a `switch` on `event.type`.
5. **Deduct all-or-nothing.** `deductForOrder()` in
   [`stock-service.ts`](../services/inventory/src/lib/stock-service.ts) runs one
   transaction that decrements every line *only if* enough stock exists
   (`quantity: { gte: qty }` in the `WHERE`). If **any** line falls short, the
   whole transaction rolls back — you never get "took the burger but not the
   fries." It also writes a `SALE` movement per product tagged with the order ID
   (that log matters later for voids).
6. **Report the outcome.** Inventory publishes `inventory.deducted` on success,
   or `inventory.deduction_failed` with exact shortfalls
   (`{ productId, requested, available }`) on failure.
7. **Orders reacts.** The orders subscriber
   ([`services/orders/src/events/subscribers.ts`](../services/orders/src/events/subscribers.ts)
   → `applyInventoryOutcome()`) moves the order `PAID → PREPARING` or
   `PAID → NEEDS_ATTENTION`. Failed orders show up in the cashier's
   "Needs Attention" queue, where a human decides (usually void + refund).
8. **Kitchen takes over.** From here it's plain REST again:
   `POST /api/orders/:id/status` advances `PREPARING → READY → COMPLETED`.
   The serving board picks up READY orders on its next poll.

### The status state machine

Enforced by the `TRANSITIONS` table in
[`order-service.ts:30`](../services/orders/src/lib/order-service.ts) — any request
for an illegal jump gets a `409 INVALID_TRANSITION`:

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: CASH order
    [*] --> PAID: CARD order
    PENDING_PAYMENT --> PAID: cashier marks paid
    PAID --> PREPARING: inventory.deducted
    PAID --> NEEDS_ATTENTION: inventory.deduction_failed
    PREPARING --> READY: kitchen
    READY --> COMPLETED: served
    PENDING_PAYMENT --> VOIDED: void (reason required)
    PAID --> VOIDED: void
    NEEDS_ATTENTION --> VOIDED: void
    PREPARING --> VOIDED: void
    READY --> VOIDED: void
    COMPLETED --> [*]
    VOIDED --> [*]
```

### Voiding: putting the stock back

Voiding runs the saga in reverse:

1. `POST /api/orders/:id/void` with a reason (min 3 chars, required — audit trail).
2. `voidOrder()` flips the status and publishes
   `order.voided { orderId, wasDeducted }`.
3. Inventory's subscriber calls `restoreForOrder()`, which **reverses its own
   `SALE` movements** for that order — it trusts its own log, not the event
   payload. If stock was never deducted (order voided while still
   PENDING_PAYMENT), there are no SALE movements, so it's a natural no-op.
   Restores are logged as `VOID_RESTORE` movements.
4. Inventory publishes `inventory.restored`; orders just logs it as an ack.

---

## 5. Idempotency — why every subscriber checks `processed_events`

The bus delivers events **at-least-once**: if a subscriber's connection drops
and reconnects (see `scheduleReconnect()` in the event bus), a handler can run
twice for the same event. If the deduction handler ran twice, an order for 2
burgers would remove 4 from stock.

The fix is a dedup ledger. Both orders and inventory have a tiny
`processed_events` table (`eventId` primary key, `handledAt`), and every handler
follows the same pattern — think of it as a guard against a double-firing
`useEffect`, but durable across restarts:

```
BEGIN TRANSACTION
  1. Have I seen this eventId before?  → yes: return "skipped", do nothing
  2. INSERT the eventId into processed_events
  3. Do the actual work (deduct stock / change order status)
COMMIT   ← the marker and the work succeed or fail TOGETHER
```

The critical detail is **same transaction**. If the marker were saved separately
from the work, a crash between the two could either lose the work or replay it.
See `applyInventoryOutcome()` in
[`order-service.ts:176`](../services/orders/src/lib/order-service.ts) and
`deductForOrder()` / `restoreForOrder()` in
[`stock-service.ts`](../services/inventory/src/lib/stock-service.ts).

---

## 6. Reference

### All five events (defined only in [`packages/shared/src/events.ts`](../packages/shared/src/events.ts))

| Event | Published by | Consumed by | Payload |
| --- | --- | --- | --- |
| `order.paid` | orders | inventory | `{ orderId, items: [{ productId, quantity }] }` |
| `inventory.deducted` | inventory | orders | `{ orderId }` |
| `inventory.deduction_failed` | inventory | orders | `{ orderId, shortfalls: [{ productId, requested, available }] }` |
| `order.voided` | orders | inventory | `{ orderId, wasDeducted }` |
| `inventory.restored` | inventory | orders (log only) | `{ orderId }` |

Every event travels in the envelope
`{ eventId, type, occurredAt, payload }` (built by `makeEnvelope()`, narrowed by
`isEvent()`).

### HTTP endpoints

**Gateway (:8080)** — the only API the web app uses:

| Route | Purpose |
| --- | --- |
| `GET /api/menu` | Composed menu (catalog ⋈ inventory) |
| `POST /api/orders` | Place order (snapshots catalog data first) |
| `GET /api/orders`, `GET /api/orders/:id` | List / fetch orders |
| `POST /api/orders/:id/pay` | Cashier marks cash order paid |
| `POST /api/orders/:id/status` | Kitchen: PREPARING → READY → COMPLETED |
| `POST /api/orders/:id/void` | Void with reason |
| `POST /api/admin/login` + `/api/admin/*` | Admin auth + menu CRUD, stock, restock, movements, sales |

**Catalog (:3001):** `GET/POST /categories`, `PATCH /categories/:id`,
`GET/POST /products`, `GET/PATCH /products/:id`, `PUT /products/:id/options`, `GET /health`

**Inventory (:3002):** `GET /stock`, `GET /stock/movements`, `POST /stock/restock`,
`GET /health` — deduction/restore happen **only via events**

**Orders (:3003):** `POST /orders`, `GET /orders`, `GET /orders/:id`,
`POST /orders/:id/pay|status|void`, `GET /stats/sales`, `GET /health`

### Ground rules recap

- A service **never** touches another service's database. Needed-now data →
  REST through the gateway. Something-happened data → events.
- Event shapes live **only** in `packages/shared` — no copy-pasted payload types.
- Money is integer centavos end to end; format only at render.
- Every JSON response is `{ data }` or `{ error: { code, message } }`.

---

## 7. What could be improved

Honest assessment, roughly ordered by impact. Several of these are documented as
deliberate MVP tradeoffs in [`DECISIONS.md`](../DECISIONS.md) and
[`README.md`](../README.md) — "known and accepted for now," not oversights.

### High impact

1. **Events aren't durable.** Postgres NOTIFY is fire-and-forget: if the
   inventory service is *down* when `order.paid` fires, that event is gone
   forever — nothing stores or replays it, and the order sits in PAID until a
   human notices. Fix: a **transactional outbox** (write the event into the
   publisher's own DB in the same transaction as the state change, with a relay
   that delivers it) feeding a real broker (Redis Streams / RabbitMQ / NATS).
   The `EventBus` interface in `packages/event-bus` was designed as exactly this
   swap point.
2. **Publish-after-commit gap.** Routes publish events *after* the DB
   transaction commits (e.g. [`services/orders/src/routes/orders.ts`](../services/orders/src/routes/orders.ts)).
   A crash in between = paid order, no event, no stock deduction. Same fix as #1
   — the outbox closes this window.
3. **Auth is a stub.** Admin login is hardcoded `admin`/`admin123` returning a
   static token kept in `localStorage`
   ([`apps/gateway/src/routes/admin.ts`](../apps/gateway/src/routes/admin.ts)),
   and kiosk/cashier/kitchen endpoints have **no auth at all** — anyone on the
   network can void orders. Fix: real user records with hashed passwords,
   short-lived JWTs or sessions, role-based access per screen.

### Medium impact

4. **Polling instead of push.** Every screen re-fetches full lists every 3s
   ([`usePolling.ts`](../apps/web/src/lib/usePolling.ts)) — simple and robust,
   but chatty and up to 3s stale. Fix: an SSE or WebSocket endpoint on the
   gateway that relays bus events to the browser; the kitchen/serving boards
   would update instantly.
5. **No automated tests.** No unit or integration tests anywhere; the only
   safety net is the end-to-end [`scripts/smoke.mjs`](../scripts/smoke.mjs),
   which needs the whole stack running. The pure logic (`TRANSITIONS`, money
   math, `composeSnapshot`) is very unit-testable.
6. **Silent replays can strand orders.** If inventory already processed an event
   but its outcome event got lost, a replay is skipped *silently* — it doesn't
   re-announce the outcome, so the order can stay stuck in PAID (noted in
   [`subscribers.ts`](../services/inventory/src/events/subscribers.ts)). A
   reconciliation job (or replay-with-republish) would close this.

### Smaller items

7. **`processed_events` grows forever** — needs a retention/pruning job.
8. **Payments are simulated** — CARD is instant-success; a real terminal
   integration would add a `PAYMENT_PENDING`-style leg to the saga.
9. **Business date uses server-local time** (`businessDate()` in
   `order-service.ts`) — fine for one store, wrong for multi-timezone.
10. **Single root `.env`** for all services — fine locally; per-service secrets
    management needed for real deployment.
11. **Docker story unfinished** — `infra/docker-compose.yml` provisions
    Postgres + Redis, but there are no service Dockerfiles yet and the planned
    `RedisEventBus` isn't implemented.
12. **Sales stats computed in-app** over recent orders — fine at this scale;
    a reporting table or materialized view when volume grows.

---

*Generated July 2026. Companion docs: [README.md](../README.md) (architecture
overview), [DECISIONS.md](../DECISIONS.md) (why things are this way),
[PLAN.md](../PLAN.md) (build status), [CLAUDE.md](../CLAUDE.md) (agent rules).*
