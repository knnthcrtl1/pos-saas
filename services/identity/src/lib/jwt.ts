/**
 * Access-token signing. Only identity signs; the gateway verifies locally with
 * the same shared secret (HS256) — no per-request round-trip. The claim shape is
 * `AccessTokenClaims` from @pos/shared so both sides stay in lockstep.
 */
import jwt from "jsonwebtoken";
import type { AccessTokenClaims, AuthUser } from "@pos/shared";
import { env } from "../env.js";

export function signAccessToken(user: AuthUser): string {
  const claims: AccessTokenClaims = {
    sub: user.id,
    username: user.username,
    role: user.role,
  };
  return jwt.sign(claims, env.jwtSecret, {
    algorithm: "HS256",
    expiresIn: env.accessTtlSeconds,
  });
}
