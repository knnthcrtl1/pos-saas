import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { EventBus } from "@pos/event-bus";
import { OrderError } from "./lib/order-service.js";
import { healthRoutes } from "./routes/health.js";
import { orderRoutes } from "./routes/orders.js";

/** Builds the Fastify app; listening is left to the caller (index.ts / tests). */
export function buildServer(bus: EventBus): FastifyInstance {
  const app = Fastify({ logger: true });

  app.setErrorHandler((err: FastifyError, _req, reply) => {
    if (err instanceof OrderError) {
      return reply
        .status(err.statusCode)
        .send({ error: { code: err.code, message: err.message } });
    }
    if (err.validation) {
      return reply
        .status(400)
        .send({ error: { code: "VALIDATION", message: err.message } });
    }
    app.log.error(err);
    return reply
      .status(err.statusCode ?? 500)
      .send({ error: { code: "INTERNAL", message: "Internal server error" } });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: { code: "NOT_FOUND", message: "Route not found" } }),
  );

  app.register(healthRoutes);
  app.register(orderRoutes(bus));

  return app;
}
