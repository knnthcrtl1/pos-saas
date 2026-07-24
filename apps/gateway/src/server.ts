import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { env } from "./env.js";
import { ServiceError } from "./lib/service-client.js";
import { menuRoutes } from "./routes/menu.js";
import { orderRoutes } from "./routes/orders.js";
import { adminRoutes } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";

export function buildServer(): FastifyInstance {
  const app = Fastify({ logger: true });

  app.register(cors, { origin: [env.webOrigin] });

  app.setErrorHandler((err: FastifyError | ServiceError, _req, reply) => {
    if (err instanceof ServiceError) {
      return reply.status(err.statusCode).send(err.body);
    }
    if ((err as FastifyError).validation) {
      return reply
        .status(400)
        .send({ error: { code: "VALIDATION", message: err.message } });
    }
    app.log.error(err);
    return reply
      .status(500)
      .send({ error: { code: "INTERNAL", message: "Internal server error" } });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: { code: "NOT_FOUND", message: "Route not found" } }),
  );

  app.get("/health", async () => ({ data: { status: "ok", service: "gateway" } }));

  app.register(authRoutes);
  app.register(menuRoutes);
  app.register(orderRoutes);
  app.register(adminRoutes);

  return app;
}
