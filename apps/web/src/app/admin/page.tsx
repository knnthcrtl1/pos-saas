"use client";
/**
 * Admin: hardcoded login (admin/admin123 — DECISIONS.md), then four tabs:
 * Dashboard (sales tiles + 7-day chart), Menu (catalog CRUD), Inventory
 * (restock + low-stock warnings), Orders (history). Data via gateway only.
 */
import { useEffect, useMemo, useState } from "react";
import {
  formatMoney,
  type AdminStockRow,
  type Category,
  type Order,
  type ProductWithOptions,
  type SalesSummary,
} from "@pos/shared";
import { api } from "@/lib/api";
import { usePolling } from "@/lib/usePolling";

// --- 7-day sales bar chart (single series → single hue, no legend) ---

function SalesChart({ days }: { days: SalesSummary["dailyTotals"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 560;
  const height = 220;
  const pad = { top: 16, right: 12, bottom: 28, left: 56 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...days.map((d) => d.totalCents));
  const step = plotW / days.length;
  const barW = Math.min(32, step - 8);
  const peak = days.reduce((best, d, i) => (d.totalCents > (days[best]?.totalCents ?? 0) ? i : best), 0);

  const gridLines = [0.5, 1].map((f) => Math.round(max * f));

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Sales, last 7 days">
        {gridLines.map((value) => {
          const y = pad.top + plotH - (value / max) * plotH;
          return (
            <g key={value}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#e2e8f0" strokeWidth={1} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize={11} fill="#64748b">
                {formatMoney(value)}
              </text>
            </g>
          );
        })}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={pad.top + plotH}
          y2={pad.top + plotH}
          stroke="#cbd5e1"
          strokeWidth={1}
        />
        {days.map((day, i) => {
          const h = (day.totalCents / max) * plotH;
          const x = pad.left + i * step + (step - barW) / 2;
          const y = pad.top + plotH - h;
          const label = new Date(`${day.date}T00:00:00`).toLocaleDateString("en-PH", {
            weekday: "short",
          });
          return (
            <g key={day.date}>
              {/* wider invisible hit target than the mark itself */}
              <rect
                x={pad.left + i * step}
                y={pad.top}
                width={step}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
              {h > 0 && (
                <path
                  d={`M${x},${y + h} L${x},${y + 4} Q${x},${y} ${x + 4},${y} L${x + barW - 4},${y} Q${x + barW},${y} ${x + barW},${y + 4} L${x + barW},${y + h} Z`}
                  fill={hover === i ? "#1d4ed8" : "#2563EB"}
                  pointerEvents="none"
                />
              )}
              {(i === peak || hover === i) && day.totalCents > 0 && (
                <text
                  x={x + barW / 2}
                  y={y - 6}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={600}
                  fill="#334155"
                  pointerEvents="none"
                >
                  {formatMoney(day.totalCents)}
                </text>
              )}
              <text
                x={pad.left + i * step + step / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize={11}
                fill="#64748b"
              >
                {label}
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && days[hover] && (
        <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs text-white shadow">
          {days[hover].date}: {formatMoney(days[hover].totalCents)} · {days[hover].orderCount}{" "}
          orders
        </div>
      )}
    </div>
  );
}

// --- tabs ---

function Dashboard() {
  const { data: sales } = usePolling<SalesSummary>(api.adminSales, 5000);
  if (!sales) return <p className="text-slate-500">Loading…</p>;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl bg-white p-5 shadow">
          <div className="text-sm font-medium text-slate-500">Today&apos;s Sales</div>
          <div className="text-4xl font-extrabold">{formatMoney(sales.todayTotalCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-5 shadow">
          <div className="text-sm font-medium text-slate-500">Orders Today</div>
          <div className="text-4xl font-extrabold">{sales.todayOrderCount}</div>
        </div>
      </div>
      <div className="rounded-xl bg-white p-5 shadow">
        <h3 className="mb-3 font-bold">Sales — last 7 days</h3>
        <SalesChart days={sales.dailyTotals} />
      </div>
      <div className="rounded-xl bg-white p-5 shadow">
        <h3 className="mb-3 font-bold">Top 5 items today</h3>
        {sales.topItems.length === 0 && <p className="text-slate-500">No sales yet today.</p>}
        <ol className="space-y-2">
          {sales.topItems.map((item, i) => (
            <li key={item.productId} className="flex items-center gap-3">
              <span className="w-6 text-right font-bold text-slate-400">{i + 1}.</span>
              <span className="flex-1">{item.name}</span>
              <span className="font-semibold">{item.quantitySold} sold</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function MenuTab() {
  const [products, setProducts] = useState<ProductWithOptions[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", categoryId: "", pricePesos: "", imageColor: "#C62828" });

  const load = async () => {
    const [p, c] = await Promise.all([api.adminProducts(), api.adminCategories()]);
    setProducts(p);
    setCategories(c);
    if (!draft.categoryId && c[0]) setDraft((d) => ({ ...d, categoryId: c[0]!.id }));
  };
  useEffect(() => {
    void load().catch((err) => setMessage(err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = async (id: string, payload: Record<string, unknown>) => {
    try {
      await api.adminUpdateProduct(id, payload);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Update failed");
    }
  };

  const create = async () => {
    const priceCents = Math.round(Number(draft.pricePesos) * 100);
    if (!draft.name || !draft.categoryId || !Number.isFinite(priceCents) || priceCents <= 0) {
      setMessage("Fill in name, category and a valid price.");
      return;
    }
    try {
      await api.adminCreateProduct({
        name: draft.name,
        categoryId: draft.categoryId,
        priceCents,
        imageColor: draft.imageColor,
      });
      setDraft((d) => ({ ...d, name: "", pricePesos: "" }));
      setMessage("Product created.");
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Create failed");
    }
  };

  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? "—";

  return (
    <div className="space-y-4">
      {message && <div className="rounded-lg bg-blue-100 p-3 text-blue-800">{message}</div>}
      <div className="rounded-xl bg-white p-4 shadow">
        <h3 className="mb-3 font-bold">Add product</h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Name
            <input
              className="mt-1 block rounded-lg border p-2"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label className="text-sm">
            Category
            <select
              className="mt-1 block rounded-lg border p-2"
              value={draft.categoryId}
              onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Price (₱)
            <input
              className="mt-1 block w-28 rounded-lg border p-2"
              type="number"
              min="0"
              step="0.01"
              value={draft.pricePesos}
              onChange={(e) => setDraft({ ...draft, pricePesos: e.target.value })}
            />
          </label>
          <label className="text-sm">
            Tile color
            <input
              className="mt-1 block h-10 w-16 rounded-lg border p-1"
              type="color"
              value={draft.imageColor}
              onChange={(e) => setDraft({ ...draft, imageColor: e.target.value })}
            />
          </label>
          <button className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white" onClick={() => void create()}>
            Add
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Product</th>
              <th className="p-3">Category</th>
              <th className="p-3">Price</th>
              <th className="p-3">Options</th>
              <th className="p-3">Active</th>
            </tr>
          </thead>
          <tbody>
            {(products ?? []).map((product) => (
              <tr key={product.id} className="border-t">
                <td className="flex items-center gap-2 p-3 font-medium">
                  <span className="h-6 w-6 rounded" style={{ backgroundColor: product.imageColor }} />
                  {product.name}
                </td>
                <td className="p-3">{categoryName(product.categoryId)}</td>
                <td className="p-3">
                  <PriceEditor
                    priceCents={product.priceCents}
                    onSave={(cents) => void update(product.id, { priceCents: cents })}
                  />
                </td>
                <td className="p-3 text-slate-500">
                  {product.options.map((o) => o.name).join(", ") || "—"}
                </td>
                <td className="p-3">
                  <button
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      product.active ? "bg-green-100 text-green-700" : "bg-slate-200 text-slate-500"
                    }`}
                    onClick={() => void update(product.id, { active: !product.active })}
                  >
                    {product.active ? "Active" : "Inactive"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PriceEditor({ priceCents, onSave }: { priceCents: number; onSave: (cents: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState((priceCents / 100).toFixed(2));
  if (!editing) {
    return (
      <button className="underline decoration-dotted" onClick={() => setEditing(true)}>
        {formatMoney(priceCents)}
      </button>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <input
        className="w-24 rounded border p-1"
        type="number"
        min="0"
        step="0.01"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button
        className="rounded bg-slate-900 px-2 py-1 text-xs font-bold text-white"
        onClick={() => {
          const cents = Math.round(Number(value) * 100);
          if (Number.isFinite(cents) && cents >= 0) onSave(cents);
          setEditing(false);
        }}
      >
        Save
      </button>
    </span>
  );
}

function InventoryTab() {
  const { data: rows, refresh } = usePolling<AdminStockRow[]>(api.adminStock, 5000);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  const restock = async (productId: string) => {
    const quantity = Number(amounts[productId]);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setMessage("Enter a positive whole quantity.");
      return;
    }
    try {
      await api.adminRestock(productId, quantity);
      setAmounts((prev) => ({ ...prev, [productId]: "" }));
      setMessage("Restocked.");
      await refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Restock failed");
    }
  };

  const lowCount = (rows ?? []).filter((r) => r.lowStock).length;

  return (
    <div className="space-y-4">
      {message && <div className="rounded-lg bg-blue-100 p-3 text-blue-800">{message}</div>}
      {lowCount > 0 && (
        <div className="rounded-lg bg-amber-100 p-3 font-semibold text-amber-800">
          ⚠ {lowCount} product{lowCount > 1 ? "s" : ""} at or below the low-stock threshold
        </div>
      )}
      <div className="overflow-x-auto rounded-xl bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Product</th>
              <th className="p-3">In stock</th>
              <th className="p-3">Threshold</th>
              <th className="p-3">Restock</th>
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((row) => (
              <tr key={row.productId} className={`border-t ${row.lowStock ? "bg-amber-50" : ""}`}>
                <td className="p-3 font-medium">{row.name}</td>
                <td className="p-3">
                  <span className={`font-bold ${row.quantity === 0 ? "text-red-600" : row.lowStock ? "text-amber-700" : ""}`}>
                    {row.quantity}
                  </span>
                  {row.quantity === 0 && (
                    <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
                      OUT
                    </span>
                  )}
                  {row.lowStock && row.quantity > 0 && (
                    <span className="ml-2 rounded-full bg-amber-200 px-2 py-0.5 text-xs font-bold text-amber-800">
                      LOW
                    </span>
                  )}
                </td>
                <td className="p-3 text-slate-500">{row.lowStockThreshold}</td>
                <td className="p-3">
                  <span className="flex items-center gap-2">
                    <input
                      className="w-20 rounded border p-1"
                      type="number"
                      min="1"
                      placeholder="qty"
                      value={amounts[row.productId] ?? ""}
                      onChange={(e) =>
                        setAmounts((prev) => ({ ...prev, [row.productId]: e.target.value }))
                      }
                    />
                    <button
                      className="rounded bg-slate-900 px-3 py-1 text-xs font-bold text-white"
                      onClick={() => void restock(row.productId)}
                    >
                      Add
                    </button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OrdersTab() {
  const { data: orders } = usePolling<Order[]>(() => api.adminOrders({ date: "today" }), 5000);
  return (
    <div className="overflow-x-auto rounded-xl bg-white shadow">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-slate-500">
          <tr>
            <th className="p-3">#</th>
            <th className="p-3">Time</th>
            <th className="p-3">Type</th>
            <th className="p-3">Items</th>
            <th className="p-3">Total</th>
            <th className="p-3">Payment</th>
            <th className="p-3">Status</th>
          </tr>
        </thead>
        <tbody>
          {(orders ?? []).map((order) => (
            <tr key={order.id} className="border-t align-top">
              <td className="p-3 font-extrabold">{order.orderNumber}</td>
              <td className="p-3">{new Date(order.createdAt).toLocaleTimeString()}</td>
              <td className="p-3">{order.type === "DINE_IN" ? "Dine In" : "Take Out"}</td>
              <td className="p-3 text-slate-600">
                {order.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}
              </td>
              <td className="p-3 font-semibold">{formatMoney(order.totalCents)}</td>
              <td className="p-3">{order.paymentMethod}</td>
              <td className="p-3">
                <span
                  className={`rounded-full px-2 py-1 text-xs font-bold ${
                    order.status === "VOIDED"
                      ? "bg-red-100 text-red-700"
                      : order.status === "NEEDS_ATTENTION"
                        ? "bg-amber-100 text-amber-800"
                        : order.status === "COMPLETED"
                          ? "bg-green-100 text-green-700"
                          : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {order.status}
                </span>
                {order.voidReason && (
                  <div className="mt-1 text-xs text-slate-400">“{order.voidReason}”</div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// --- page shell with login gate ---

const TABS = ["Dashboard", "Menu", "Inventory", "Orders"] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  const [token, setToken] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    setToken(localStorage.getItem("pos-admin-token"));
    setChecked(true);
  }, []);

  const login = async () => {
    try {
      const { token: t } = await api.login(username, password);
      localStorage.setItem("pos-admin-token", t);
      setToken(t);
      setLoginError(null);
    } catch {
      setLoginError("Invalid credentials");
    }
  };

  const body = useMemo(() => {
    switch (tab) {
      case "Dashboard":
        return <Dashboard />;
      case "Menu":
        return <MenuTab />;
      case "Inventory":
        return <InventoryTab />;
      case "Orders":
        return <OrdersTab />;
    }
  }, [tab]);

  if (!checked) return null;

  if (!token) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <form
          className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-8 shadow"
          onSubmit={(e) => {
            e.preventDefault();
            void login();
          }}
        >
          <h1 className="text-2xl font-bold">Admin Login</h1>
          <input
            className="w-full rounded-lg border p-3"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <input
            className="w-full rounded-lg border p-3"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {loginError && <p className="text-sm text-red-600">{loginError}</p>}
          <button className="w-full rounded-lg bg-slate-900 py-3 font-bold text-white">
            Sign in
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl p-4">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Admin</h1>
        <button
          className="text-sm text-slate-500 underline"
          onClick={() => {
            localStorage.removeItem("pos-admin-token");
            setToken(null);
          }}
        >
          Sign out
        </button>
      </header>
      <nav className="mb-4 flex gap-2">
        {TABS.map((t) => (
          <button
            key={t}
            className={`rounded-full px-4 py-2 text-sm font-semibold ${
              tab === t ? "bg-slate-900 text-white" : "bg-white shadow"
            }`}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </nav>
      {body}
    </main>
  );
}
