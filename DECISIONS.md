# Decisions

Non-obvious choices and their reasoning. See README for the architecture itself.

## Postgres LISTEN/NOTIFY instead of Redis pub/sub

The dev machine has no Docker and no Redis, but PostgreSQL 18 runs locally.
The spec's Redis channel is replaced by `NOTIFY/LISTEN` on a dedicated
**pos_bus** database, behind the `EventBus` interface in `packages/event-bus`.

- Same semantics as Redis pub/sub: fire-and-forget fan-out, at-most-once for
  offline subscribers, at-least-once for connected ones (reconnects can replay).
- `pos_bus` holds **no tables** — it is purely the broker channel. This does not
  violate "no shared databases": no service data lives there.
- Swap point for production: implement `RedisEventBus` (or an outbox + real
  broker) against the same interface; services don't change.

## Hardcoded admin auth

`admin` / `admin123` at the gateway, exchanged for the static bearer token
`pos-admin-token` kept in localStorage. This is a stub: no hashing, no expiry,
no users table. Chosen to keep the MVP focused on the POS/saga mechanics.

## Idempotency over delivery guarantees

Every subscriber records handled `eventId`s in its own `processed_events`
table inside the same transaction as its side effects. Replays are no-ops.
Known gaps, accepted for MVP and documented in README:

- Publish happens after commit; a crash in between loses the event.
- A replay of an already-processed event does not republish the outcome, so a
  missed outcome event leaves the order in PAID until manually resolved.

## Stock restore reverses movements, not payload

`order.voided` carries only `{ orderId, wasDeducted }`. Inventory restores by
reversing its **own SALE movements** for that order — self-contained, correct
even for duplicate void events, and a no-op if nothing was ever deducted.

## Card payments are instant

`paymentMethod: CARD` creates the order directly in PAID (simulated terminal)
and publishes `order.paid` immediately. CASH waits for the cashier's
"Mark Paid". Walk-up cashier orders are created as CASH then paid in the same
action.

## Sales figures include unfinished orders

The dashboard counts PAID / PREPARING / READY / COMPLETED (money collected),
and excludes NEEDS_ATTENTION and VOIDED. NEEDS_ATTENTION is treated as
not-yet-revenue because the expected resolution is a void/refund.

## Prisma migrations generated offline

Initial migrations were produced with `prisma migrate diff --from-empty`
(no DB connection needed) and applied with `migrate deploy`. For MVP,
migrations + seed are run explicitly (`pnpm migrate && pnpm seed`); a
containerized deployment would run them from each service's entrypoint.

## Admin edits to seeded rows

Catalog re-seed upserts by stable UUID and overwrites seeded rows' fields;
inventory re-seed never overwrites existing stock levels.
