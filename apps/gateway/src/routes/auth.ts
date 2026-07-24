/**
 * Auth BFF: proxies login/refresh/logout to the identity service, plus a local
 * /me that decodes the access JWT the gateway already trusts (no round-trip).
 */
import type { FastifyInstance } from "fastify";
import type { AuthTokens, LoginRequest, LogoutRequest, RefreshRequest } from "@pos/shared";
import { env } from "../env.js";
import { http } from "../lib/service-client.js";
import { verifyAuth } from "../lib/auth.js";

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: LoginRequest }>("/api/auth/login", async (req) => ({
    data: await http.post<AuthTokens>(`${env.identityUrl}/auth/login`, req.body),
  }));

  app.post<{ Body: RefreshRequest }>("/api/auth/refresh", async (req) => ({
    data: await http.post<AuthTokens>(`${env.identityUrl}/auth/refresh`, req.body),
  }));

  app.post<{ Body: LogoutRequest }>("/api/auth/logout", async (req) => ({
    data: await http.post<{ ok: true }>(`${env.identityUrl}/auth/logout`, req.body),
  }));

  app.get("/api/auth/me", async (req, reply) => {
    const user = verifyAuth(req);
    if (!user) {
      return reply
        .status(401)
        .send({ error: { code: "UNAUTHORIZED", message: "Authentication required" } });
    }
    return { data: user };
  });
}
