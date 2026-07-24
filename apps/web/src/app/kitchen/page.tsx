"use client";
/** Kitchen display: PREPARING / READY cards with elapsed time and advance buttons. */
import { useEffect, useState } from "react";
import { Role, type Order } from "@pos/shared";
import { api } from "@/lib/api";
import { usePolling } from "@/lib/usePolling";
import { RequireRole } from "@/components/RequireRole";

function ElapsedTime({ since }: { since: string }) {
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 1000));
  const mm = Math.floor(seconds / 60);
  const ss = (seconds % 60).toString().padStart(2, "0");
  const urgent = mm >= 5;
  return (
    <span className={`font-mono text-lg font-bold ${urgent ? "text-red-600" : "text-slate-500"}`}>
      {mm}:{ss}
    </span>
  );
}

function OrderCard({
  order,
  actionLabel,
  onAction,
  busy,
}: {
  order: Order;
  actionLabel: string;
  onAction: () => void;
  busy: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow">
      <div className="flex items-center justify-between">
        <span className="text-3xl font-extrabold">{order.orderNumber}</span>
        <ElapsedTime since={order.updatedAt} />
      </div>
      <ul className="flex-1 text-sm text-slate-700">
        {order.items.map((item) => (
          <li key={item.id}>
            <span className="font-bold">{item.quantity}×</span> {item.nameSnapshot}
            {item.selectedOptions.length > 0 && (
              <span className="text-slate-500">
                {" "}
                ({item.selectedOptions.map((o) => o.choiceLabel).join(", ")})
              </span>
            )}
          </li>
        ))}
      </ul>
      <span className="text-xs text-slate-400">{order.type === "DINE_IN" ? "Dine In" : "Take Out"}</span>
      <button
        className="rounded-lg bg-slate-900 py-3 text-lg font-bold text-white disabled:opacity-40"
        disabled={busy}
        onClick={onAction}
      >
        {actionLabel}
      </button>
    </div>
  );
}

export default function KitchenPage() {
  return (
    <RequireRole roles={[Role.KITCHEN, Role.ADMIN]}>
      <KitchenScreen />
    </RequireRole>
  );
}

function KitchenScreen() {
  const { data: orders, refresh } = usePolling<Order[]>(() =>
    api.orders({ statuses: ["PREPARING", "READY"], date: "today" }),
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const advance = async (order: Order, to: "READY" | "COMPLETED") => {
    if (busyId) return;
    setBusyId(order.id);
    try {
      await api.setOrderStatus(order.id, to);
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const preparing = (orders ?? []).filter((o) => o.status === "PREPARING");
  const ready = (orders ?? []).filter((o) => o.status === "READY");

  return (
    <main className="min-h-screen bg-slate-900 p-4">
      <h1 className="mb-4 text-2xl font-bold text-white">Kitchen Display</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <section>
          <h2 className="mb-2 text-lg font-bold text-amber-400">
            Preparing ({preparing.length})
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {preparing.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                actionLabel="Mark Ready"
                busy={busyId === order.id}
                onAction={() => void advance(order, "READY")}
              />
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-lg font-bold text-green-400">Ready ({ready.length})</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {ready.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                actionLabel="Complete (picked up)"
                busy={busyId === order.id}
                onAction={() => void advance(order, "COMPLETED")}
              />
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
