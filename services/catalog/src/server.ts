import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { healthRoutes } from "./routes/health.js";
import { categoryRoutes } from "./routes/categories.js";
import { productRoutes } from "./routes/products.js";

/** Builds the Fastify app; listening is left to the caller (index.ts / tests). */
export function buildServer(): FastifyInstance {
  const app = Fastify({ logger: true });

  // Every response — success or error — uses the shared envelope.
  app.setErrorHandler((err: FastifyError, _req, reply) => {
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
  app.register(categoryRoutes);
  app.register(productRoutes);

  return app;
}
