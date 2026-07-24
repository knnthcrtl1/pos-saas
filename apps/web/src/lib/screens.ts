import { Role } from "@pos/shared";

/**
 * The app's screens and who may reach them. `roles: null` means public (the
 * customer kiosk). Everything else is gated — enforced for real at the gateway;
 * these lists drive navigation and the client-side RequireRole guard.
 */
export type Screen = {
  href: string;
  label: string;
  desc: string;
  roles: Role[] | null;
};

export const SCREENS: Screen[] = [
  { href: "/kiosk", label: "Customer Kiosk", desc: "Self-service ordering", roles: null },
  {
    href: "/cashier",
    label: "Cashier",
    desc: "Payments, walk-up orders, voids",
    roles: [Role.CASHIER, Role.ADMIN],
  },
  {
    href: "/kitchen",
    label: "Kitchen Display",
    desc: "Preparing → Ready → Completed",
    roles: [Role.KITCHEN, Role.ADMIN],
  },
  {
    href: "/serving",
    label: "Now Serving",
    desc: "Order numbers board",
    roles: [Role.CASHIER, Role.ADMIN],
  },
  { href: "/admin", label: "Admin", desc: "Menu, inventory, sales", roles: [Role.ADMIN] },
];

export function canAccess(roles: Role[] | null, role: Role | undefined): boolean {
  return roles === null || (role !== undefined && roles.includes(role));
}
