import type { FastifyInstance } from "fastify";
import type { LoginRequest, LogoutRequest, RefreshRequest } from "@pos/shared";
import { login, logout, refresh } from "../lib/auth-service.js";

const loginBody = {
  type: "object",
  required: ["username", "password"],
  additionalProperties: false,
  properties: {
    username: { type: "string", minLength: 1, maxLength: 100 },
    password: { type: "string", minLength: 1, maxLength: 200 },
  },
} as const;

const refreshBody = {
  type: "object",
  required: ["refreshToken"],
  additionalProperties: false,
  properties: {
    refreshToken: { type: "string", minLength: 1, maxLength: 200 },
  },
} as const;

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: LoginRequest }>(
    "/auth/login",
    { schema: { body: loginBody } },
    async (req) => ({ data: await login(req.body.username, req.body.password) }),
  );

  app.post<{ Body: RefreshRequest }>(
    "/auth/refresh",
    { schema: { body: refreshBody } },
    async (req) => ({ data: await refresh(req.body.refreshToken) }),
  );

  app.post<{ Body: LogoutRequest }>(
    "/auth/logout",
    { schema: { body: refreshBody } },
    async (req) => {
      await logout(req.body.refreshToken);
      return { data: { ok: true } };
    },
  );
}
