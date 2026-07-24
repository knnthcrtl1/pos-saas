/**
 * Auth domain logic: credential verification, JWT issuance, and rotating refresh
 * sessions. All writes go through here.
 *
 *   login   → verify password, issue access JWT + new refresh session
 *   refresh → validate + rotate the refresh token (old one is revoked)
 *   logout  → revoke the refresh session
 *
 * Refresh tokens are opaque random strings; only their SHA-256 hash is stored,
 * so a database leak can't be replayed as a valid token.
 */
import { randomBytes, createHash } from "node:crypto";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import type { AuthTokens } from "@pos/shared";
import { prisma } from "../db/client.js";
import { env } from "../env.js";
import { signAccessToken } from "./jwt.js";
import { toAuthUser } from "./mappers.js";
import type { User } from "../generated/prisma/client.js";

export class AuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 401,
  ) {
    super(message);
  }
}

export function hashPassword(plain: string): Promise<string> {
  return argonHash(plain);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Issues an access JWT and persists a fresh refresh session for the user. */
async function issueTokens(user: User): Promise<AuthTokens> {
  const authUser = toAuthUser(user);
  const refreshToken = randomBytes(32).toString("hex");
  await prisma.session.create({
    data: {
      userId: user.id,
      refreshTokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + env.refreshTtlSeconds * 1000),
    },
  });
  return { accessToken: signAccessToken(authUser), refreshToken, user: authUser };
}

export async function login(username: string, password: string): Promise<AuthTokens> {
  const user = await prisma.user.findUnique({ where: { username } });
  // Verify even when the user is missing (against a real dummy hash) so the
  // endpoint spends comparable CPU either way and doesn't leak which usernames exist.
  const ok = user
    ? user.active && (await argonVerify(user.passwordHash, password))
    : await argonVerify(await dummyHash(), password).catch(() => false);
  if (!user || !ok) {
    throw new AuthError("BAD_CREDENTIALS", "Invalid username or password");
  }
  return issueTokens(user);
}

export async function refresh(refreshToken: string): Promise<AuthTokens> {
  const tokenHash = hashToken(refreshToken);
  const session = await prisma.session.findUnique({
    where: { refreshTokenHash: tokenHash },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    throw new AuthError("INVALID_REFRESH", "Refresh token is invalid or expired");
  }
  if (!session.user.active) {
    throw new AuthError("USER_DISABLED", "Account is disabled", 403);
  }
  // Rotate: revoke the presented token, then mint a new pair.
  return prisma.$transaction(async () => {
    await prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
    return issueTokens(session.user);
  });
}

export async function logout(refreshToken: string): Promise<void> {
  await prisma.session.updateMany({
    where: { refreshTokenHash: hashToken(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** A valid argon2 hash of a throwaway value, computed once and reused. */
let dummyHashPromise: Promise<string> | undefined;
function dummyHash(): Promise<string> {
  return (dummyHashPromise ??= argonHash(randomBytes(16).toString("hex")));
}
