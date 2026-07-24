/**
 * Client-side route guard. Redirects to /login when signed out, and shows a
 * "not authorized" notice when the signed-in role isn't allowed. UX only — the
 * gateway is the real enforcement point for every guarded API call.
 */
"use client";
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Role } from "@pos/shared";
import { useAuth } from "@/lib/auth";

export function RequireRole({
  roles,
  children,
}: {
  roles: Role[];
  children: ReactNode;
}) {
  const { user, ready } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (ready && !user) {
      const next = encodeURIComponent(window.location.pathname);
      router.replace(`/login?next=${next}`);
    }
  }, [ready, user, router]);

  if (!ready || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center text-slate-400">
        Loading…
      </main>
    );
  }

  if (!roles.includes(user.role)) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-2xl font-bold">Not authorized</h1>
        <p className="text-slate-500">
          Signed in as <span className="font-semibold">{user.username}</span> ({user.role}).
          This screen requires {roles.join(" or ")}.
        </p>
        <Link href="/" className="text-sm text-slate-900 underline">
          Back to home
        </Link>
      </main>
    );
  }

  return <>{children}</>;
}
