/**
 * Event bus for cross-service workflows. Local/MVP transport is Postgres
 * LISTEN/NOTIFY on a dedicated broker database (`pos_bus`) — same fire-and-forget
 * pub/sub semantics as the Redis channel a compose deployment would use, so the
 * saga code is transport-agnostic. Payloads are well under the 8 KB NOTIFY limit.
 *
 * Delivery is at-least-once from the subscriber's perspective (reconnects can
 * re-run handlers); every subscriber must stay idempotent via its
 * `processed_events` table.
 */
import pg from "pg";
import type { DomainEvent } from "@pos/shared";

const { Pool, Client } = pg;

/** Single channel all domain events flow through. */
export const BUS_CHANNEL = "pos_events";

export type EventHandler = (event: DomainEvent) => Promise<void> | void;

/** Minimal logger surface — compatible with Fastify's logger and console. */
export interface BusLogger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

export interface EventBus {
  publish(event: DomainEvent): Promise<void>;
  /** Registers a handler; the first call opens the LISTEN connection. */
  subscribe(handler: EventHandler): Promise<void>;
  close(): Promise<void>;
}

const RECONNECT_DELAY_MS = 2000;

export class PgEventBus implements EventBus {
  private readonly pool: InstanceType<typeof Pool>;
  private readonly handlers: EventHandler[] = [];
  private listenClient: InstanceType<typeof Client> | null = null;
  private closed = false;
  private connecting: Promise<void> | null = null;

  constructor(
    private readonly connectionString: string,
    private readonly log: BusLogger = console,
  ) {
    this.pool = new Pool({ connectionString, max: 2 });
  }

  async publish(event: DomainEvent): Promise<void> {
    // NOTIFY takes no bind params, so use pg_notify() for safe parameterization.
    await this.pool.query("SELECT pg_notify($1, $2)", [
      BUS_CHANNEL,
      JSON.stringify(event),
    ]);
  }

  async subscribe(handler: EventHandler): Promise<void> {
    this.handlers.push(handler);
    if (!this.listenClient && !this.connecting) {
      await this.startListening();
    } else if (this.connecting) {
      await this.connecting;
    }
  }

  private async startListening(): Promise<void> {
    if (this.closed) return;
    this.connecting = (async () => {
      const client = new Client({ connectionString: this.connectionString });
      client.on("notification", (msg) => {
        if (msg.channel !== BUS_CHANNEL || !msg.payload) return;
        this.dispatch(msg.payload);
      });
      client.on("error", (err) => {
        this.log.error(`event-bus listen connection error: ${err.message}`);
        this.scheduleReconnect(client);
      });
      client.on("end", () => {
        if (!this.closed) this.scheduleReconnect(client);
      });
      await client.connect();
      await client.query(`LISTEN ${BUS_CHANNEL}`);
      this.listenClient = client;
      this.log.info(`event-bus listening on channel "${BUS_CHANNEL}"`);
    })();
    try {
      await this.connecting;
    } finally {
      this.connecting = null;
    }
  }

  private dispatch(raw: string): void {
    let event: DomainEvent;
    try {
      event = JSON.parse(raw) as DomainEvent;
    } catch {
      this.log.warn(`event-bus: dropping malformed payload: ${raw.slice(0, 200)}`);
      return;
    }
    for (const handler of this.handlers) {
      Promise.resolve(handler(event)).catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.log.error(`event-bus handler failed for ${event.type}: ${message}`);
      });
    }
  }

  private scheduleReconnect(deadClient: InstanceType<typeof Client>): void {
    if (this.closed) return;
    if (this.listenClient === deadClient) this.listenClient = null;
    deadClient.removeAllListeners();
    void deadClient.end().catch(() => undefined);
    setTimeout(() => {
      if (this.closed || this.listenClient || this.connecting) return;
      this.startListening().catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.log.error(`event-bus reconnect failed, retrying: ${message}`);
        this.scheduleReconnect(deadClient);
      });
    }, RECONNECT_DELAY_MS).unref?.();
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.listenClient) {
      await this.listenClient.end().catch(() => undefined);
      this.listenClient = null;
    }
    await this.pool.end();
  }
}

/** Factory so services never new up a transport class directly (swap point for Redis). */
export function createEventBus(connectionString: string, log?: BusLogger): EventBus {
  return new PgEventBus(connectionString, log);
}
