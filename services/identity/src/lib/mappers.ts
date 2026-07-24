import type { AuthUser, Role } from "@pos/shared";
import type { User } from "../generated/prisma/client.js";

/** DB row → client-safe identity (never leaks passwordHash). */
export function toAuthUser(user: User): AuthUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role as Role,
  };
}
