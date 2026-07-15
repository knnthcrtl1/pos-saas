# POS MVP — Quick-Service Restaurant

TypeScript microservices monorepo: customer kiosk, cashier, kitchen display,
now-serving board, and admin — backed by three Fastify+Prisma services with
per-service databases and an event-driven order/inventory saga.

## Quick start (local, no Docker)

Prereqs: Node ≥ 20, pnpm 10, local PostgreSQL running on `localhost:5432`.

```bash
pnpm install
pnpm generate               # per-service Prisma clients (gitignored)
cp .env.example .env        # fill in your Postgres password (every CHANGE_ME)
pnpm setup                  # creates pos_catalog, pos_inventory, pos_orders, pos_bus
pnpm migrate                # prisma migrate deploy per service
pnpm seed                   # ~20 Jollibee-style products + stock levels
pnpm dev                    # all services + gateway + web, in parallel
```

Verify end-to-end: `pnpm smoke` (with the stack running).

## The five screens

| URL | Screen |
| --- | --- |
| http://localhost:3000/kiosk | Customer kiosk (touch, portrait & landscape) |
| http://localhost:3000/cashier | Cashier — payments, walk-up orders, voids, needs-attention queue |
| http://localhost:3000/kitchen | Kitchen display — Preparing → Ready → Completed |
| http://localhost:3000/serving | Now Serving board |
| http://localhost:3000/admin | Admin — menu, inventory, sales (login: `admin` / `admin123`) |

## Architecture

```
                       ┌─────────────────────┐
                       │   apps/web (Next)   │  5 screens, 3s polling
                       └──────────┬──────────┘
                                  │ REST (only the gateway is visible to web)
                       ┌──────────▼──────────┐
                       │ apps/gateway (BFF)  │  :8080  merge/compose/auth-stub
                       └───┬──────┬──────┬───┘
                REST       │      │      │       REST
        ┌──────────────────▼┐  ┌──▼───────────┐  ┌▼─────────────────┐
        │ services/catalog  │  │ services/    │  │ services/orders  │
        │ :3001             │  │ inventory    │  │ :3003            │
        │ pos_catalog DB    │  │ :3002        │  │ pos_orders DB    │
        └───────────────────┘  │ pos_inventory│  └────────┬─────────┘
                               └──────┬───────┘           │
                                      │   events (pub/sub)│
                               ┌──────▼───────────────────▼──────┐
                               │  event bus: Postgres LISTEN/    │
                               │  NOTIFY on pos_bus ("pos_events")│
                               └─────────────────────────────────┘
```

Rules: the frontend talks **only** to the gateway; each service owns exactly one
database and never touches another's; sync REST for queries/commands, async
events for cross-service workflows.

## Event flow (saga-lite)

1. Order is **PAID** (cashier marks cash paid, or simulated card pays instantly)
   → orders publishes `order.paid` with line items.
2. Inventory attempts an **atomic all-or-nothing deduction**:
   - success → `inventory.deducted` → orders moves PAID → **PREPARING** (kitchen queue)
   - shortage → `inventory.deduction_failed` → orders moves PAID → **NEEDS_ATTENTION**
     (cashier resolves, typically voiding/refunding)
3. Voiding an order → `order.voided` → inventory reverses that order's SALE
   movements → `inventory.restored`.

Delivery is at-least-once and handlers are **idempotent**: every subscriber
records the envelope `eventId` in its own `processed_events` table in the same
transaction as its side effects, so replays are no-ops. A production system
would harden this with a transactional outbox and a durable broker (see below).

Money is integer **centavos** (₱) everywhere; formatting happens only at the
edge via `@pos/shared` money utils. Orders snapshots product name/price at
order time, so it never needs catalog's data.

## Order status flow

```
PENDING_PAYMENT ─pay→ PAID ─deducted→ PREPARING ─→ READY ─→ COMPLETED
                        └─deduction_failed→ NEEDS_ATTENTION
        (any non-terminal status) ─void+reason→ VOIDED (stock restored)
```

## Repo layout

```
apps/web         Next.js frontend (kiosk/cashier/kitchen/serving/admin)
apps/gateway     Fastify BFF — the only API the web sees
services/catalog   categories, products, option groups        → pos_catalog
services/inventory stock levels, movements, atomic deduction  → pos_inventory
services/orders    order lifecycle, daily numbers, saga       → pos_orders
packages/shared    types, event contracts, money utils, seed data
packages/event-bus EventBus interface + Postgres LISTEN/NOTIFY transport
infra/             docker-compose (Postgres+Redis) — future deploy path
scripts/           setup-db, smoke test
```

## Deploying with Docker (future path)

`infra/docker-compose.yml` runs Postgres (with the 4-DB init script) and Redis.
The event bus is behind the `EventBus` interface in `packages/event-bus`; a
compose deployment would add a `RedisEventBus` implementation (~30 lines),
service Dockerfiles, and run migrations/seed from each container entrypoint.
This path is intentionally not wired up because the MVP targets a no-Docker
Windows dev machine.

## MVP limitations (deliberate)

- No real payments (card is simulated), no receipts.
- Auth is a hardcoded admin stub (`admin`/`admin123`, static bearer token).
- Realtime is 3-second polling; websockets/SSE are the next upgrade.
- Event bus is fire-and-forget pub/sub (Postgres NOTIFY): if a subscriber is
  down when an event fires, the event is missed — the idempotency ledger makes
  replays safe, but nothing replays automatically. Production: outbox + broker.
- On a replayed event that was already processed, subscribers stay silent
  rather than republishing their outcome.
- No ingredient-level BOM, multi-branch, service discovery, or k8s.
- Single timezone (server local) for business dates.
