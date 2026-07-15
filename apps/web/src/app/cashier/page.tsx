"use client";
/**
 * Cashier: pending kiosk cash orders (mark Paid), NEEDS_ATTENTION queue from
 * failed stock deductions, void with required reason, and a compact POS grid
 * for walk-up orders (created as CASH and immediately marked paid).
 */
import { useMemo, useState } from "react";
import { formatMoney, type MenuProduct, type Order } from "@pos/shared";
import { api, type MenuGroup } from "@/lib/api";
import { usePolling } from "@/lib/usePolling";

interface WalkUpLine {
  product: MenuProduct;
  quantity: number;
}

export default function CashierPage() {
  const { data: orders, refresh } = usePolling<Order[]>(() =>
    api.orders({ date: "today" }),
  );
  const { data: menu } = usePolling<MenuGroup[]>(api.menu, 10_000);

  const [walkUp, setWalkUp] = useState<WalkUpLine[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [voidTarget, setVoidTarget] = useState<Order | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [flash, setFlash] = useState<string | null>(null);

  const pending = useMemo(
    () => (orders ?? []).filter((o) => o.status === "PENDING_PAYMENT"),
    [orders],
  );
  const needsAttention = useMemo(
    () => (orders ?? []).filter((o) => o.status === "NEEDS_ATTENTION"),
    [orders],
  );
  const active = useMemo(
    () =>
      (orders ?? []).filter((o) =>
        ["PAID", "PREPARING", "READY"].includes(o.status),
      ),
    [orders],
  );

  const markPaid = async (order: Order) => {
    if (busyId) return;
    setBusyId(order.id);
    try {
      await api.payOrder(order.id);
      setFlash(`Order ${order.orderNumber} paid`);
      await refresh();
    } catch (err) {
      setFlash(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setBusyId(null);
    }
  };

  const submitVoid = async () => {
    if (!voidTarget || voidReason.trim().length < 3 || busyId) return;
    setBusyId(voidTarget.id);
    try {
      await api.voidOrder(voidTarget.id, voidReason.trim());
      setFlash(`Order ${voidTarget.orderNumber} voided`);
      setVoidTarget(null);
      setVoidReason("");
      await refresh();
    } catch (err) {
      setFlash(err instanceof Error ? err.message : "Void failed");
    } finally {
      setBusyId(null);
    }
  };

  const walkUpTotal = walkUp.reduce(
    (acc, l) => acc + l.product.priceCents * l.quantity,
    0,
  );

  const placeWalkUp = async () => {
    if (walkUp.length === 0 || busyId) return;
    setBusyId("walk-up");
    try {
      const order = await api.createOrder({
        type: "TAKE_OUT",
        paymentMethod: "CASH",
        items: walkUp.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
      });
      await api.payOrder(order.id); // walk-up cash is collected on the spot
      setFlash(`Walk-up order ${order.orderNumber} placed & paid`);
      setWalkUp([]);
      await refresh();
    } catch (err) {
      setFlash(err instanceof Error ? err.message : "Walk-up order failed");
    } finally {
      setBusyId(null);
    }
  };

  const addWalkUp = (product: MenuProduct) => {
    if (!product.available) return;
    setWalkUp((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        return prev.map((l) =>
          l.product.id === product.id
            ? { ...l, quantity: Math.min(20, l.quantity + 1) }
            : l,
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  return (
    <main className="grid min-h-screen gap-4 p-4 lg:grid-cols-[1fr_420px]">
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Cashier</h1>
        {flash && (
          <div className="rounded-lg bg-blue-100 p-3 text-blue-800">{flash}</div>
        )}

        {needsAttention.length > 0 && (
          <section className="rounded-xl border-2 border-red-400 bg-red-50 p-4">
            <h2 className="mb-2 text-lg font-bold text-red-700">
              ⚠ Needs Attention (insufficient stock)
            </h2>
            <div className="space-y-2">
              {needsAttention.map((order) => (
                <div key={order.id} className="flex items-center gap-3 rounded-lg bg-white p-3 shadow-sm">
                  <span className="text-2xl font-extrabold">{order.orderNumber}</span>
                  <span className="flex-1 text-sm text-slate-600">
                    {order.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}
                  </span>
                  <span className="font-bold">{formatMoney(order.totalCents)}</span>
                  <button
                    className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white"
                    onClick={() => setVoidTarget(order)}
                  >
                    Void / Refund
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="rounded-xl bg-white p-4 shadow">
          <h2 className="mb-2 text-lg font-bold">Awaiting Payment</h2>
          {pending.length === 0 && <p className="text-slate-500">No pending orders.</p>}
          <div className="space-y-2">
            {pending.map((order) => (
              <div key={order.id} className="flex items-center gap-3 rounded-lg bg-slate-50 p-3">
                <span className="text-2xl font-extrabold">{order.orderNumber}</span>
                <span className="flex-1 text-sm text-slate-600">
                  {order.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}
                </span>
                <span className="font-bold">{formatMoney(order.totalCents)}</span>
                <button
                  className="rounded-lg bg-green-600 px-4 py-2 font-semibold text-white disabled:opacity-40"
                  disabled={busyId === order.id}
                  onClick={() => void markPaid(order)}
                >
                  Mark Paid
                </button>
                <button
                  className="rounded-lg bg-slate-200 px-3 py-2 font-semibold"
                  onClick={() => setVoidTarget(order)}
                >
                  Void
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl bg-white p-4 shadow">
          <h2 className="mb-2 text-lg font-bold">In Progress</h2>
          {active.length === 0 && <p className="text-slate-500">Nothing in progress.</p>}
          <div className="space-y-2">
            {active.map((order) => (
              <div key={order.id} className="flex items-center gap-3 rounded-lg bg-slate-50 p-3">
                <span className="text-xl font-extrabold">{order.orderNumber}</span>
                <span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-bold">
                  {order.status}
                </span>
                <span className="flex-1 text-sm text-slate-600">
                  {order.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}
                </span>
                <span className="font-bold">{formatMoney(order.totalCents)}</span>
                <button
                  className="rounded-lg bg-slate-200 px-3 py-2 font-semibold"
                  onClick={() => setVoidTarget(order)}
                >
                  Void
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Walk-up POS grid */}
      <aside className="flex flex-col rounded-xl bg-white p-4 shadow">
        <h2 className="mb-2 text-lg font-bold">Walk-up Order</h2>
        <div className="grid flex-1 auto-rows-min grid-cols-3 gap-2 overflow-y-auto">
          {(menu ?? []).flatMap((group) =>
            group.products.map((product) => (
              <button
                key={product.id}
                className={`rounded-lg p-2 text-left text-xs font-semibold text-white ${
                  product.available ? "active:scale-95" : "opacity-40"
                }`}
                style={{ backgroundColor: product.imageColor }}
                onClick={() => addWalkUp(product)}
              >
                {product.name}
                <div className="font-normal">{formatMoney(product.priceCents)}</div>
              </button>
            )),
          )}
        </div>
        <div className="mt-3 space-y-1 border-t pt-3">
          {walkUp.map((line) => (
            <div key={line.product.id} className="flex items-center gap-2 text-sm">
              <button
                className="h-7 w-7 rounded bg-slate-200 font-bold"
                onClick={() =>
                  setWalkUp((prev) =>
                    prev
                      .map((l) =>
                        l.product.id === line.product.id
                          ? { ...l, quantity: l.quantity - 1 }
                          : l,
                      )
                      .filter((l) => l.quantity > 0),
                  )
                }
              >
                −
              </button>
              <span className="w-6 text-center font-bold">{line.quantity}</span>
              <span className="flex-1 truncate">{line.product.name}</span>
              <span className="font-semibold">
                {formatMoney(line.product.priceCents * line.quantity)}
              </span>
            </div>
          ))}
          <div className="flex justify-between pt-2 text-lg font-bold">
            <span>Total</span>
            <span>{formatMoney(walkUpTotal)}</span>
          </div>
          <button
            className="mt-2 w-full rounded-xl bg-green-600 py-3 text-lg font-bold text-white disabled:opacity-40"
            disabled={walkUp.length === 0 || busyId === "walk-up"}
            onClick={() => void placeWalkUp()}
          >
            {busyId === "walk-up" ? "Placing…" : "Cash Received — Place Order"}
          </button>
        </div>
      </aside>

      {/* Void modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6">
            <h3 className="mb-2 text-xl font-bold">
              Void order {voidTarget.orderNumber}?
            </h3>
            <p className="mb-3 text-sm text-slate-600">
              A reason is required. Paid stock will be restored automatically.
            </p>
            <textarea
              className="mb-4 w-full rounded-lg border p-3"
              rows={3}
              placeholder="Reason (required, min 3 characters)"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <button
                className="rounded-xl bg-slate-200 py-3 font-bold"
                onClick={() => {
                  setVoidTarget(null);
                  setVoidReason("");
                }}
              >
                Cancel
              </button>
              <button
                className="rounded-xl bg-red-600 py-3 font-bold text-white disabled:opacity-40"
                disabled={voidReason.trim().length < 3 || busyId === voidTarget.id}
                onClick={() => void submitVoid()}
              >
                Void Order
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
