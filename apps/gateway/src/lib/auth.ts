/**
 * Local JWT verification + role guards. The gateway holds the same HMAC secret
 * as identity and verifies the access token itself on every guarded request —
 * no per-call round-trip to identity. On success the decoded identity is stashed
 * on `req.auth` for handlers to use.
 */
import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import jwt from "jsonwebtoken";
import type { AccessTokenClaims, AuthUser, Role } from "@pos/shared";
import { env } from "../env.js";

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthUser;
  }
}

/** Verifies the Bearer token; returns the identity or null if missing/invalid. */
export function verifyAuth(req: FastifyRequest): AuthUser | null {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  try {
    const claims = jwt.verify(header.slice(7), env.jwtSecret, {
      algorithms: ["HS256"],
    }) as AccessTokenClaims;
    return { id: claims.sub, username: claims.username, role: claims.role };
  } catch {
    return null;
  }
}

function deny(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.status(status).send({ error: { code, message } });
}

/**
 * preHandler factory: requires a valid token whose role is in `roles`.
 * 401 when the token is missing/invalid, 403 when the role isn't allowed.
 */
export function requireRole(...roles: Role[]): preHandlerHookHandler {
  return async (req, reply) => {
    const user = verifyAuth(req);
    if (!user) return deny(reply, 401, "UNAUTHORIZED", "Authentication required");
    if (!roles.includes(user.role)) {
      return deny(reply, 403, "FORBIDDEN", "You do not have access to this resource");
    }
    req.auth = user;
  };
}
