# Build Plan

Dependency-ordered build; each phase is verified before the next starts.

## Service boundaries

| Service   | Owns                                           | Database      |
| --------- | ---------------------------------------------- | ------------- |
| catalog   | Category, Product, ProductOption               | pos_catalog   |
| inventory | StockLevel, StockMovement, ProcessedEvent      | pos_inventory |
| orders    | Order, OrderItem, OrderCounter, ProcessedEvent | pos_orders    |
| gateway   | nothing (BFF/aggregation only)                 | —             |
| web       | nothing (UI only, talks only to gateway)       | —             |

## Event contracts (Redis channel `pos.events`)

Envelope `{ eventId, type, occurredAt, payload }` — defined in `packages/shared/src/events.ts`.

- `order.paid` (orders → inventory): deduct stock atomically
- `inventory.deducted` (inventory → orders): PAID → PREPARING
- `inventory.deduction_failed` (inventory → orders): PAID → NEEDS_ATTENTION
- `order.voided` (orders → inventory): restore stock if it was deducted
- `inventory.restored` (inventory → orders): informational ack

At-least-once delivery; every subscriber records `eventId` in a `processed_events` table
inside the same transaction as its side effects (replay-safe).

## Phases

- [x] Phase 0 — Monorepo scaffold (root manifests, tsconfig, dotfiles, git init)
- [x] Phase 1 — `packages/shared`: money utils, event contracts, domain enums/DTOs, API types, seed data
- [x] Phase 2 — Local infra (REVISED: no Docker on this machine — local Postgres 18,
      4-DB setup script, `packages/event-bus` with LISTEN/NOTIFY transport)
- [x] Phase 3 — `services/catalog`: categories/products REST, migrations, seed
- [x] Phase 4 — `services/inventory`: stock REST + transactional stock service
- [x] Phase 5 — `services/orders` + full saga (publisher/subscribers both sides, idempotency)
- [x] Phase 6 — `apps/gateway`: typed clients, order composition, admin auth, aggregate endpoints
- [x] Phase 7 — `apps/web`: kiosk, cashier, kitchen, serving, admin (3s polling)
- [x] Phase 8 — E2E smoke script + README/CLAUDE/DECISIONS docs
- [x] Runtime verification — setup → migrate → seed → dev → smoke all green
      (note: `tsx watch` starts silently broken on this machine; dev scripts
      use `node --import tsx --watch` instead)

## Per-phase verification

Every phase: `tsc --noEmit` clean. Services additionally: `prisma validate`, committed
migrations, idempotent seeds. Final: `docker compose up --build` from clean clone +
`pnpm smoke` (happy path + insufficient-stock path).
