import Link from "next/link";

const screens = [
  { href: "/kiosk", label: "Customer Kiosk", desc: "Self-service ordering" },
  { href: "/cashier", label: "Cashier", desc: "Payments, walk-up orders, voids" },
  { href: "/kitchen", label: "Kitchen Display", desc: "Preparing → Ready → Completed" },
  { href: "/serving", label: "Now Serving", desc: "Order numbers board" },
  { href: "/admin", label: "Admin", desc: "Menu, inventory, sales" },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 p-8">
      <h1 className="text-3xl font-bold">POS MVP</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {screens.map((screen) => (
          <Link
            key={screen.href}
            href={screen.href}
            className="rounded-xl bg-white p-6 shadow transition hover:shadow-md"
          >
            <div className="text-lg font-semibold">{screen.label}</div>
            <div className="text-sm text-slate-500">{screen.desc}</div>
          </Link>
        ))}
      </div>
    </main>
  );
}
