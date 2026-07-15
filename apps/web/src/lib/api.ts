/**
 * The web app talks ONLY to the gateway. All calls unwrap the { data } / { error }
 * envelope; failures throw ApiError with the server's code/message.
 */
import type {
  AdminStockRow,
  Category,
  CreateOrderRequest,
  MenuProduct,
  Order,
  ProductWithOptions,
  SalesSummary,
  StockLevel,
} from "@pos/shared";

const GATEWAY =
  process.env.NEXT_PUBLIC_GATEWAY_URL ?? "http://localhost:8080";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GATEWAY}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as
    | { data: T }
    | { error: { code: string; message: string } }
    | null;
  if (!res.ok || body === null || "error" in (body ?? {})) {
    const error =
      body && "error" in body
        ? body.error
        : { code: "NETWORK", message: "Request failed" };
    throw new ApiError(error.code, error.message, res.status);
  }
  return (body as { data: T }).data;
}

function adminHeaders(): Record<string, string> {
  const token =
    typeof window !== "undefined" ? localStorage.getItem("pos-admin-token") : null;
  return token ? { authorization: `Bearer ${token}` } : {};
}

export type MenuGroup = { category: Category; products: MenuProduct[] };

export const api = {
  // public
  menu: () => request<MenuGroup[]>("/api/menu"),
  createOrder: (order: CreateOrderRequest) =>
    request<Order>("/api/orders", { method: "POST", body: JSON.stringify(order) }),
  orders: (params: { statuses?: string[]; date?: string }) => {
    const search = new URLSearchParams();
    if (params.statuses?.length) search.set("statuses", params.statuses.join(","));
    if (params.date) search.set("date", params.date);
    const q = search.toString();
    return request<Order[]>(`/api/orders${q ? `?${q}` : ""}`);
  },
  payOrder: (id: string) => request<Order>(`/api/orders/${id}/pay`, { method: "POST" }),
  setOrderStatus: (id: string, status: string) =>
    request<Order>(`/api/orders/${id}/status`, {
      method: "POST",
      body: JSON.stringify({ status }),
    }),
  voidOrder: (id: string, reason: string) =>
    request<Order>(`/api/orders/${id}/void`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  // admin
  login: (username: string, password: string) =>
    request<{ token: string }>("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  adminProducts: () =>
    request<ProductWithOptions[]>("/api/admin/products", { headers: adminHeaders() }),
  adminCategories: () =>
    request<Category[]>("/api/admin/categories", { headers: adminHeaders() }),
  adminCreateProduct: (payload: unknown) =>
    request<ProductWithOptions>("/api/admin/products", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: adminHeaders(),
    }),
  adminUpdateProduct: (id: string, payload: unknown) =>
    request<ProductWithOptions>(`/api/admin/products/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
      headers: adminHeaders(),
    }),
  adminStock: () => request<AdminStockRow[]>("/api/admin/stock", { headers: adminHeaders() }),
  adminRestock: (productId: string, quantity: number) =>
    request<StockLevel>("/api/admin/restock", {
      method: "POST",
      body: JSON.stringify({ productId, quantity }),
      headers: adminHeaders(),
    }),
  adminSales: () => request<SalesSummary>("/api/admin/sales", { headers: adminHeaders() }),
  adminOrders: (params: { date?: string } = {}) => {
    const q = params.date ? `?date=${params.date}` : "";
    return request<Order[]>(`/api/admin/orders${q}`, { headers: adminHeaders() });
  },
};
