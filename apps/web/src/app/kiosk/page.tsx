"use client";
/**
 * Customer kiosk: welcome → dine-in/take-out → menu → item detail → cart →
 * payment → confirmation. Polls the menu every 3s (stock-outs flip tiles to
 * "Unavailable"), resets to welcome after 60s idle, and guards Place Order
 * against double-taps. Layout works portrait (1080×1920) and landscape.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatMoney, type MenuProduct, type Order, type OrderType } from "@pos/shared";
import { api, type MenuGroup } from "@/lib/api";
import { usePolling } from "@/lib/usePolling";

const IDLE_MS = 60_000;
const MAX_QTY = 20;

interface CartLine {
  product: MenuProduct;
  quantity: number;
  selections: { optionId: string; choiceId: string }[];
}

function lineUnitPrice(line: CartLine): number {
  const deltas = line.selections.reduce((acc, sel) => {
    const option = line.product.options.find((o) => o.id === sel.optionId);
    const choice = option?.choices.find((c) => c.id === sel.choiceId);
    return acc + (choice?.priceDeltaCents ?? 0);
  }, 0);
  return line.product.priceCents + deltas;
}

function selectionLabels(line: CartLine): string {
  return line.selections
    .map((sel) => {
      const option = line.product.options.find((o) => o.id === sel.optionId);
      const choice = option?.choices.find((c) => c.id === sel.choiceId);
      return choice && choice.priceDeltaCents >= 0 ? choice.label : null;
    })
    .filter(Boolean)
    .join(", ");
}

type Step = "welcome" | "type" | "menu" | "cart" | "payment" | "confirm";

export default function KioskPage() {
  const [step, setStep] = useState<Step>("welcome");
  const [orderType, setOrderType] = useState<OrderType>("DINE_IN");
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [detail, setDetail] = useState<MenuProduct | null>(null);
  const [detailQty, setDetailQty] = useState(1);
  const [detailSelections, setDetailSelections] = useState<
    { optionId: string; choiceId: string }[]
  >([]);
  const [placing, setPlacing] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [placeError, setPlaceError] = useState<string | null>(null);

  const { data: menu } = usePolling<MenuGroup[]>(api.menu);

  const reset = useCallback(() => {
    setStep("welcome");
    setCart([]);
    setDetail(null);
    setPlacedOrder(null);
    setPlaceError(null);
    setPlacing(false);
  }, []);

  // 60s idle → back to welcome.
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const bump = () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(reset, IDLE_MS);
    };
    bump();
    window.addEventListener("pointerdown", bump);
    return () => {
      window.removeEventListener("pointerdown", bump);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [reset]);

  const categories = useMemo(() => menu ?? [], [menu]);
  const currentGroup =
    categories.find((g) => g.category.id === activeCategory) ?? categories[0];

  const cartTotal = cart.reduce(
    (acc, line) => acc + lineUnitPrice(line) * line.quantity,
    0,
  );
  const cartCount = cart.reduce((acc, line) => acc + line.quantity, 0);

  const openDetail = (product: MenuProduct) => {
    if (!product.available) return;
    setDetail(product);
    setDetailQty(1);
    // Preselect the first (usually zero-delta) choice of each option group.
    setDetailSelections(
      product.options.map((option) => ({
        optionId: option.id,
        choiceId: option.choices[0]?.id ?? "",
      })),
    );
  };

  const addToCart = () => {
    if (!detail) return;
    setCart((prev) => [
      ...prev,
      { product: detail, quantity: detailQty, selections: detailSelections },
    ]);
    setDetail(null);
  };

  const placeOrder = async (paymentMethod: "CASH" | "CARD") => {
    if (placing || cart.length === 0) return; // double-tap + empty-cart guards
    setPlacing(true);
    setPlaceError(null);
    try {
      const order = await api.createOrder({
        type: orderType,
        paymentMethod,
        items: cart.map((line) => ({
          productId: line.product.id,
          quantity: line.quantity,
          selections: line.selections,
        })),
      });
      setPlacedOrder(order);
      setStep("confirm");
      setCart([]);
    } catch (err) {
      setPlaceError(err instanceof Error ? err.message : "Could not place order");
    } finally {
      setPlacing(false);
    }
  };

  // --- screens ---

  if (step === "welcome") {
    return (
      <button
        className="flex min-h-screen w-full flex-col items-center justify-center gap-8 bg-red-600 text-white"
        onClick={() => setStep("type")}
      >
        <span className="text-6xl font-extrabold tracking-tight sm:text-8xl">
          Tap to Order
        </span>
        <span className="text-2xl opacity-80">Fresh &amp; fast, made for you</span>
      </button>
    );
  }

  if (step === "type") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-10 p-8">
        <h1 className="text-4xl font-bold sm:text-6xl">Where will you eat?</h1>
        <div className="grid w-full max-w-3xl gap-6 sm:grid-cols-2">
          {(
            [
              ["DINE_IN", "Dine In"],
              ["TAKE_OUT", "Take Out"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              className="rounded-3xl bg-white p-12 text-3xl font-bold shadow-lg transition active:scale-95"
              onClick={() => {
                setOrderType(value);
                setStep("menu");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="text-lg text-slate-500 underline" onClick={reset}>
          Start over
        </button>
      </main>
    );
  }

  if (step === "confirm" && placedOrder) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-green-600 p-8 text-white">
        <div className="text-3xl font-semibold">Your order number</div>
        <div className="text-[10rem] font-extrabold leading-none sm:text-[14rem]">
          {placedOrder.orderNumber}
        </div>
        <div className="text-2xl">
          {placedOrder.paymentMethod === "CASH"
            ? "Please pay at the counter to start your order."
            : "Payment received — watch the Now Serving screen!"}
        </div>
        <div className="text-xl opacity-80">Total: {formatMoney(placedOrder.totalCents)}</div>
        <button
          className="mt-6 rounded-2xl bg-white px-10 py-5 text-2xl font-bold text-green-700"
          onClick={reset}
        >
          Done
        </button>
      </main>
    );
  }

  if (step === "cart" || step === "payment") {
    return (
      <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-4 p-6">
        <h1 className="text-3xl font-bold">{step === "cart" ? "Your Order" : "Payment"}</h1>
        <div className="flex-1 space-y-3 overflow-y-auto">
          {cart.length === 0 && (
            <p className="text-xl text-slate-500">Your cart is empty.</p>
          )}
          {cart.map((line, i) => (
            <div key={i} className="flex items-center gap-4 rounded-xl bg-white p-4 shadow">
              <span
                className="h-12 w-12 shrink-0 rounded-lg"
                style={{ backgroundColor: line.product.imageColor }}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-lg font-semibold">{line.product.name}</div>
                {selectionLabels(line) && (
                  <div className="text-sm text-slate-500">{selectionLabels(line)}</div>
                )}
                <div className="text-sm text-slate-500">
                  {formatMoney(lineUnitPrice(line))} each
                </div>
              </div>
              {step === "cart" && (
                <div className="flex items-center gap-2">
                  <button
                    className="h-10 w-10 rounded-full bg-slate-200 text-xl font-bold"
                    onClick={() =>
                      setCart((prev) =>
                        prev
                          .map((l, idx) =>
                            idx === i ? { ...l, quantity: l.quantity - 1 } : l,
                          )
                          .filter((l) => l.quantity > 0),
                      )
                    }
                  >
                    −
                  </button>
                  <span className="w-8 text-center text-xl font-bold">{line.quantity}</span>
                  <button
                    className="h-10 w-10 rounded-full bg-slate-200 text-xl font-bold disabled:opacity-40"
                    disabled={line.quantity >= MAX_QTY}
                    onClick={() =>
                      setCart((prev) =>
                        prev.map((l, idx) =>
                          idx === i
                            ? { ...l, quantity: Math.min(MAX_QTY, l.quantity + 1) }
                            : l,
                        ),
                      )
                    }
                  >
                    +
                  </button>
                </div>
              )}
              <div className="w-24 text-right text-lg font-bold">
                {formatMoney(lineUnitPrice(line) * line.quantity)}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl bg-white p-4 shadow">
          <div className="flex justify-between text-2xl font-bold">
            <span>Total</span>
            <span>{formatMoney(cartTotal)}</span>
          </div>
        </div>

        {placeError && (
          <div className="rounded-lg bg-red-100 p-3 text-red-700">{placeError}</div>
        )}

        {step === "cart" ? (
          <div className="grid grid-cols-2 gap-4">
            <button
              className="rounded-2xl bg-slate-200 py-5 text-xl font-bold"
              onClick={() => setStep("menu")}
            >
              Add More
            </button>
            <button
              className="rounded-2xl bg-red-600 py-5 text-xl font-bold text-white disabled:opacity-40"
              disabled={cart.length === 0}
              onClick={() => setStep("payment")}
            >
              Checkout
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <button
              className="rounded-2xl bg-amber-500 py-6 text-xl font-bold text-white disabled:opacity-40"
              disabled={placing}
              onClick={() => void placeOrder("CASH")}
            >
              {placing ? "Placing…" : "Cash at Counter"}
            </button>
            <button
              className="rounded-2xl bg-blue-600 py-6 text-xl font-bold text-white disabled:opacity-40"
              disabled={placing}
              onClick={() => void placeOrder("CARD")}
            >
              {placing ? "Placing…" : "Card (simulated)"}
            </button>
            <button
              className="col-span-2 rounded-2xl bg-slate-200 py-4 text-lg font-semibold"
              onClick={() => setStep("cart")}
            >
              Back to Cart
            </button>
          </div>
        )}
      </main>
    );
  }

  // step === "menu"
  return (
    <main className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between bg-red-600 p-4 text-white">
        <h1 className="text-2xl font-bold">
          Menu <span className="text-base font-normal opacity-80">({orderType === "DINE_IN" ? "Dine In" : "Take Out"})</span>
        </h1>
        <button
          className="rounded-xl bg-white px-6 py-3 text-lg font-bold text-red-600"
          onClick={() => setStep("cart")}
        >
          Cart ({cartCount}) · {formatMoney(cartTotal)}
        </button>
      </header>

      <nav className="flex gap-2 overflow-x-auto bg-white p-3 shadow">
        {categories.map((group) => (
          <button
            key={group.category.id}
            className={`whitespace-nowrap rounded-full px-5 py-2 text-lg font-semibold ${
              currentGroup?.category.id === group.category.id
                ? "bg-red-600 text-white"
                : "bg-slate-100"
            }`}
            onClick={() => setActiveCategory(group.category.id)}
          >
            {group.category.name}
          </button>
        ))}
      </nav>

      <section className="grid flex-1 grid-cols-2 gap-4 overflow-y-auto p-4 sm:grid-cols-3 lg:grid-cols-4">
        {currentGroup?.products.map((product) => (
          <button
            key={product.id}
            className={`flex flex-col overflow-hidden rounded-2xl bg-white text-left shadow transition ${
              product.available ? "active:scale-95" : "opacity-50"
            }`}
            onClick={() => openDetail(product)}
          >
            <span className="relative block h-28 w-full" style={{ backgroundColor: product.imageColor }}>
              {!product.available && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-lg font-bold text-white">
                  Unavailable
                </span>
              )}
            </span>
            <span className="flex flex-1 flex-col p-3">
              <span className="text-lg font-semibold leading-tight">{product.name}</span>
              <span className="mt-auto pt-2 text-lg font-bold text-red-600">
                {formatMoney(product.priceCents)}
              </span>
            </span>
          </button>
        ))}
      </section>

      {detail && (
        <div className="fixed inset-0 z-10 flex items-end justify-center bg-black/50 sm:items-center">
          <div className="w-full max-w-lg rounded-t-3xl bg-white p-6 sm:rounded-3xl">
            <div className="mb-4 flex items-center gap-4">
              <span className="h-16 w-16 rounded-xl" style={{ backgroundColor: detail.imageColor }} />
              <div>
                <div className="text-2xl font-bold">{detail.name}</div>
                <div className="text-xl font-semibold text-red-600">
                  {formatMoney(detail.priceCents)}
                </div>
              </div>
            </div>

            {detail.options.map((option) => (
              <div key={option.id} className="mb-4">
                <div className="mb-2 text-lg font-semibold">{option.name}</div>
                <div className="flex flex-wrap gap-2">
                  {option.choices.map((choice) => {
                    const selected = detailSelections.some(
                      (s) => s.optionId === option.id && s.choiceId === choice.id,
                    );
                    return (
                      <button
                        key={choice.id}
                        className={`rounded-full px-4 py-2 font-semibold ${
                          selected ? "bg-red-600 text-white" : "bg-slate-100"
                        }`}
                        onClick={() =>
                          setDetailSelections((prev) =>
                            prev.map((s) =>
                              s.optionId === option.id
                                ? { optionId: option.id, choiceId: choice.id }
                                : s,
                            ),
                          )
                        }
                      >
                        {choice.label}
                        {choice.priceDeltaCents > 0 && ` +${formatMoney(choice.priceDeltaCents)}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="mb-6 flex items-center justify-center gap-6">
              <button
                className="h-14 w-14 rounded-full bg-slate-200 text-2xl font-bold"
                onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
              >
                −
              </button>
              <span className="w-12 text-center text-3xl font-bold">{detailQty}</span>
              <button
                className="h-14 w-14 rounded-full bg-slate-200 text-2xl font-bold disabled:opacity-40"
                disabled={detailQty >= MAX_QTY}
                onClick={() => setDetailQty((q) => Math.min(MAX_QTY, q + 1))}
              >
                +
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                className="rounded-2xl bg-slate-200 py-4 text-lg font-bold"
                onClick={() => setDetail(null)}
              >
                Cancel
              </button>
              <button
                className="rounded-2xl bg-red-600 py-4 text-lg font-bold text-white"
                onClick={addToCart}
              >
                Add to Order
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
