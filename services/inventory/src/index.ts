import { env } from "./env.js";
import { createEventBus } from "@pos/event-bus";
import { buildServer } from "./server.js";
import { prisma } from "./db/client.js";
import { registerSubscribers } from "./events/subscribers.js";

const app = buildServer();
const bus = createEventBus(env.busUrl, app.log);

try {
  await registerSubscribers(bus, app.log);
  await app.listen({ port: env.port, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await app.close();
    await bus.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
