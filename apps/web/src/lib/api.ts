/**
 * The web app talks ONLY to the gateway. All calls unwrap the { data } / { error }
 * envelope; failures throw ApiError with the server's code/message.
 *
 * Auth: the short-lived access token lives in memory (`authStore`), the rotating
 * refresh token in localStorage. Guarded calls attach the access token; on a 401
 * they transparently refresh once and retry. See lib/auth.tsx for the React glue.
 */
import type {
  AdminStockRow,
  AuthTokens,
  AuthUser,
  Category,
  CreateOrderRequest,
  MenuProduct,
  Order,
  PayOrderRequest,
  ProductWithOptions,
  SalesSummary,
  StockLevel,
} from "@pos/shared";

const GATEWAY =
  process.env.NEXT_PUBLIC_GATEWAY_URL ?? "http://localhost:8080";

const REFRESH_KEY = "pos-refresh-token";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// --- auth token store (access token in memory, refresh token in localStorage) ---

let accessToken: string | null = null;
let currentUser: AuthUser | null = null;
let listeners: Array<() => void> = [];

export const authStore = {
  getAccessToken: () => accessToken,
  getUser: () => currentUser,
  getRefreshToken: () =>
    typeof window !== "undefined" ? localStorage.getItem(REFRESH_KEY) : null,
  setSession(tokens: AuthTokens) {
    accessToken = tokens.accessToken;
    currentUser = tokens.user;
    if (typeof window !== "undefined") {
      localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
    }
    listeners.forEach((fn) => fn());
  },
  clear() {
    accessToken = null;
    currentUser = null;
    if (typeof window !== "undefined") {
      localStorage.removeItem(REFRESH_KEY);
    }
    listeners.forEach((fn) => fn());
  },
  subscribe(fn: () => void) {
    listeners.push(fn);
    return () => {
      listeners = listeners.filter((l) => l !== fn);
    };
  },
};

function authHeaders(): Record<string, string> {
  return accessToken ? { authorization: `Bearer ${accessToken}` } : {};
}

/** Exchanges the stored refresh token for a new session. Clears it on failure. */
async function refreshSession(): Promise<boolean> {
  const refreshToken = authStore.getRefreshToken();
  if (!refreshToken) return false;
  try {
    const tokens = await request<AuthTokens>("/api/auth/refresh", {
      method: "POST",
      body: JSON.stringify({ refreshToken }),
    });
    authStore.setSession(tokens);
    return true;
  } catch {
    authStore.clear();
    return false;
  }
}

type RequestOpts = { auth?: boolean; _retried?: boolean };

async function request<T>(
  path: string,
  init?: RequestInit,
  opts: RequestOpts = {},
): Promise<T> {
  const res = await fetch(`${GATEWAY}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(opts.auth ? authHeaders() : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });

  // Guarded call rejected: refresh once and retry before surfacing the error.
  if (res.status === 401 && opts.auth && !opts._retried) {
    if (await refreshSession()) {
      return request<T>(path, init, { ...opts, _retried: true });
    }
  }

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

export type MenuGroup = { category: Category; products: MenuProduct[] };

export const api = {
  // --- auth ---
  login: async (username: string, password: string) => {
    const tokens = await request<AuthTokens>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    authStore.setSession(tokens);
    return tokens;
  },
  /** Hydrate a session from the stored refresh token (on app load). */
  refresh: async (): Promise<AuthUser> => {
    if (!(await refreshSession())) {
      throw new ApiError("SESSION_EXPIRED", "Session expired", 401);
    }
    return authStore.getUser()!;
  },
  logout: async () => {
    const refreshToken = authStore.getRefreshToken();
    authStore.clear();
    if (refreshToken) {
      await request("/api/auth/logout", {
        method: "POST",
        body: JSON.stringify({ refreshToken }),
      }).catch(() => {});
    }
  },

  // --- public ---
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

  // --- guarded (CASHIER/KITCHEN/ADMIN per action) ---
  payOrder: (id: string, payment: PayOrderRequest = {}) =>
    request<Order>(
      `/api/orders/${id}/pay`,
      { method: "POST", body: JSON.stringify(payment) },
      { auth: true },
    ),
  setOrderStatus: (id: string, status: string) =>
    request<Order>(
      `/api/orders/${id}/status`,
      { method: "POST", body: JSON.stringify({ status }) },
      { auth: true },
    ),
  voidOrder: (id: string, reason: string) =>
    request<Order>(
      `/api/orders/${id}/void`,
      { method: "POST", body: JSON.stringify({ reason }) },
      { auth: true },
    ),

  // --- admin (ADMIN only) ---
  adminProducts: () =>
    request<ProductWithOptions[]>("/api/admin/products", {}, { auth: true }),
  adminCategories: () =>
    request<Category[]>("/api/admin/categories", {}, { auth: true }),
  adminCreateProduct: (payload: unknown) =>
    request<ProductWithOptions>(
      "/api/admin/products",
      { method: "POST", body: JSON.stringify(payload) },
      { auth: true },
    ),
  adminUpdateProduct: (id: string, payload: unknown) =>
    request<ProductWithOptions>(
      `/api/admin/products/${id}`,
      { method: "PATCH", body: JSON.stringify(payload) },
      { auth: true },
    ),
  adminStock: () => request<AdminStockRow[]>("/api/admin/stock", {}, { auth: true }),
  adminRestock: (productId: string, quantity: number) =>
    request<StockLevel>(
      "/api/admin/restock",
      { method: "POST", body: JSON.stringify({ productId, quantity }) },
      { auth: true },
    ),
  adminSales: () => request<SalesSummary>("/api/admin/sales", {}, { auth: true }),
  adminOrders: (params: { date?: string } = {}) => {
    const q = params.date ? `?date=${params.date}` : "";
    return request<Order[]>(`/api/admin/orders${q}`, {}, { auth: true });
  },
};
