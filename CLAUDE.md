# POS MVP — Agent Instructions

TypeScript microservices monorepo (pnpm workspaces). Read README.md for
architecture, DECISIONS.md for tradeoffs, PLAN.md for build status.

## Service boundaries — never cross database boundaries

| Package | Owns | Database |
| --- | --- | --- |
| `services/catalog` | Category, Product, ProductOption | `pos_catalog` |
| `services/inventory` | StockLevel, StockMovement, ProcessedEvent | `pos_inventory` |
| `services/orders` | Order, OrderItem, OrderCounter, ProcessedEvent | `pos_orders` |
| `apps/gateway` | nothing — BFF/aggregation only | — |
| `apps/web` | nothing — UI only, talks ONLY to the gateway | — |

**A service never queries another service's database.** Cross-service reads go
through REST (gateway composes); cross-service workflows go through events.
Orders snapshots product name/price at order time for this reason.

## Event contract rules

- Contracts live in `packages/shared/src/events.ts` — the ONLY place event
  shapes are defined. Never duplicate payload types in a service.
- Envelope: `{ eventId, type, occurredAt, payload }` via `makeEnvelope()`;
  narrow with `isEvent()`.
- Transport is behind `packages/event-bus` (`EventBus` interface; current impl
  is Postgres LISTEN/NOTIFY on the `pos_bus` database, channel `pos_events`).
  Never talk to the transport directly from service code.
- Every subscriber must be idempotent: check + insert `eventId` into its
  `processed_events` table **in the same transaction** as its side effects.
- Adding an event: add to `EventType` + payload interface + `DomainEvent`
  union in shared, rebuild shared, then wire publisher/subscriber.

## Money

Integer **centavos** (`Cents` type from `@pos/shared`) everywhere — DB columns,
APIs, events. Never floats, never pesos-as-decimal in logic. Formatting only at
display time via `formatMoney()`. Arithmetic via `lineTotal()` / `sum()`.

## Order status flow

```
PENDING_PAYMENT ─pay→ PAID ─inventory.deducted→ PREPARING → READY → COMPLETED
                        └─inventory.deduction_failed→ NEEDS_ATTENTION
   any non-terminal ─void (reason required)→ VOIDED  → stock restored via events
```

Transitions are enforced in `services/orders/src/lib/order-service.ts`
(`TRANSITIONS` table). Add new states there, nowhere else.

## Conventions

- Fastify + Prisma per service; structure: `src/routes/`, `src/events/`
  (publishers + subscribers), `src/db/`, `src/lib/`.
- Every JSON response uses the envelope `{ data }` or
  `{ error: { code, message } }` — including errors from the gateway.
- Write endpoints validate with Fastify JSON schemas (`additionalProperties: false`).
- TS strict everywhere; shared wire types come from `@pos/shared` only.
- Env: root `.env` (see `.env.example`); each entry point loads it via
  `src/env.ts`. Prisma CLI commands use `dotenv -e ../../.env --`.
- After editing `packages/shared` or `packages/event-bus`, run their `build`
  (services import the compiled `dist`).

## Commands

```bash
pnpm setup      # create the 4 databases (scripts/setup-db.mjs)
pnpm migrate    # prisma migrate deploy in every service
pnpm seed       # catalog then inventory (stable UUIDs, idempotent)
pnpm dev        # everything in parallel (web on :3000, gateway :8080)
pnpm typecheck  # tsc --noEmit across all workspaces
pnpm smoke      # end-to-end saga test (stack must be running)
```
