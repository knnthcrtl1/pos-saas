"use client";
/** Now Serving board: big order numbers, Preparing vs Ready columns. */
import { Role, type Order } from "@pos/shared";
import { api } from "@/lib/api";
import { usePolling } from "@/lib/usePolling";
import { RequireRole } from "@/components/RequireRole";

export default function ServingPage() {
  return (
    <RequireRole roles={[Role.CASHIER, Role.ADMIN]}>
      <ServingScreen />
    </RequireRole>
  );
}

function ServingScreen() {
  const { data: orders } = usePolling<Order[]>(() =>
    api.orders({ statuses: ["PREPARING", "READY"], date: "today" }),
  );

  const preparing = (orders ?? []).filter((o) => o.status === "PREPARING");
  const ready = (orders ?? []).filter((o) => o.status === "READY");

  return (
    <main className="grid min-h-screen grid-cols-2 bg-slate-950 text-white">
      <section className="border-r border-slate-700 p-6">
        <h2 className="mb-6 text-center text-3xl font-bold text-amber-400 sm:text-5xl">
          PREPARING
        </h2>
        <div className="flex flex-wrap justify-center gap-6">
          {preparing.map((order) => (
            <span key={order.id} className="text-6xl font-extrabold text-slate-300 sm:text-8xl">
              {order.orderNumber}
            </span>
          ))}
        </div>
      </section>
      <section className="p-6">
        <h2 className="mb-6 text-center text-3xl font-bold text-green-400 sm:text-5xl">
          NOW SERVING
        </h2>
        <div className="flex flex-wrap justify-center gap-6">
          {ready.map((order) => (
            <span
              key={order.id}
              className="animate-pulse text-6xl font-extrabold text-green-300 sm:text-8xl"
            >
              {order.orderNumber}
            </span>
          ))}
        </div>
      </section>
    </main>
  );
}
