"use client";
import Link from "next/link";
import { useAuth } from "@/lib/auth";
import { SCREENS, canAccess } from "@/lib/screens";

export default function Home() {
  const { user, ready, logout } = useAuth();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">POS MVP</h1>
        {ready &&
          (user ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="text-slate-500">
                {user.username} · <span className="font-semibold">{user.role}</span>
              </span>
              <button className="text-slate-500 underline" onClick={() => void logout()}>
                Sign out
              </button>
            </div>
          ) : (
            <Link href="/login" className="text-sm font-semibold text-slate-900 underline">
              Sign in
            </Link>
          ))}
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {SCREENS.map((screen) => {
          const allowed = canAccess(screen.roles, user?.role);
          const locked = ready && !allowed;
          return (
            <Link
              key={screen.href}
              href={locked ? "/login" : screen.href}
              className={`rounded-xl bg-white p-6 shadow transition hover:shadow-md ${
                locked ? "opacity-60" : ""
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="text-lg font-semibold">{screen.label}</div>
                {locked && <span className="text-xs text-slate-400">🔒</span>}
              </div>
              <div className="text-sm text-slate-500">{screen.desc}</div>
            </Link>
          );
        })}
      </div>
    </main>
  );
}
