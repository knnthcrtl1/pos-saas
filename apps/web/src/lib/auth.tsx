/**
 * Client-side auth context. Holds the logged-in user, hydrates a session from the
 * stored refresh token on load, and exposes login/logout. The tokens themselves
 * live in `authStore` (lib/api.ts) — this is just the React-facing view of it.
 */
"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { AuthUser } from "@pos/shared";
import { api, authStore } from "./api";

type AuthContextValue = {
  user: AuthUser | null;
  /** False until the initial refresh-token hydration completes. */
  ready: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Keep React in sync with the token store (login, logout, silent refresh
    // failure all flow through it).
    const unsubscribe = authStore.subscribe(() => setUser(authStore.getUser()));

    // Hydrate from a persisted refresh token, if any.
    (async () => {
      if (authStore.getRefreshToken()) {
        await api.refresh().catch(() => undefined);
      }
      setReady(true);
    })();

    return unsubscribe;
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    await api.login(username, password);
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
  }, []);

  return (
    <AuthContext.Provider value={{ user, ready, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
