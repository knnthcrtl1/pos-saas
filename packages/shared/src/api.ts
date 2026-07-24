/**
 * REST request/response types shared by services, gateway, and web.
 * Every JSON response is wrapped in the `ApiOk` / `ApiErr` envelope.
 */
import type { Cents } from "./money.js";
import type { OrderStatus, OrderType, PaymentMethod, Role } from "./enums.js";
import type {
  Category,
  Order,
  Product,
  ProductOption,
  ScPwdHolder,
  StockLevel,
  StockMovement,
} from "./dto.js";

/** Successful response envelope. */
export interface ApiOk<T> {
  data: T;
}

/** Error response envelope. */
export interface ApiErr {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiOk<T> | ApiErr;

// --- catalog ---

export type CategoryListResponse = ApiOk<Category[]>;
export type ProductListResponse = ApiOk<Product[]>;

/** Product with its option groups, as returned by catalog and composed by the gateway. */
export interface ProductWithOptions extends Product {
  options: ProductOption[];
}

export interface CreateProductRequest {
  categoryId: string;
  name: string;
  priceCents: Cents;
  imageColor: string;
  lowStockThreshold?: number;
  active?: boolean;
}

export type UpdateProductRequest = Partial<CreateProductRequest>;

// --- gateway: kiosk menu (catalog ⋈ inventory) ---

/** Menu tile: catalog product merged with live availability from inventory. */
export interface MenuProduct extends ProductWithOptions {
  /** false when stock is 0 or product is inactive — kiosk shows "Unavailable". */
  available: boolean;
  stockQuantity: number;
}

export type MenuResponse = ApiOk<
  { category: Category; products: MenuProduct[] }[]
>;

// --- orders ---

export interface CreateOrderItemInput {
  productId: string;
  /** 1–20 per line. */
  quantity: number;
  /** Chosen option→choice pairs; gateway resolves labels/prices into snapshots. */
  selections?: { optionId: string; choiceId: string }[];
  /** false for alcohol/tobacco — excluded from SC/PWD discount. Defaults true. */
  scPwdEligible?: boolean;
}

/** What the web sends to the gateway. */
export interface CreateOrderRequest {
  type: OrderType;
  paymentMethod: PaymentMethod;
  items: CreateOrderItemInput[];
  /** SC/PWD cardholder, when the discount is applied at placement (e.g. walk-up). */
  scPwd?: ScPwdHolder;
}

/**
 * What the gateway sends to the orders service: every line already snapshotted
 * (name/price/options resolved from catalog) so orders never reads catalog's DB.
 */
export interface CreateOrderSnapshotRequest {
  type: OrderType;
  paymentMethod: PaymentMethod;
  items: {
    productId: string;
    nameSnapshot: string;
    priceSnapshotCents: Cents;
    quantity: number;
    selectedOptions: {
      optionId: string;
      optionName: string;
      choiceId: string;
      choiceLabel: string;
      priceDeltaCents: Cents;
    }[];
    /** false for alcohol/tobacco — excluded from SC/PWD discount. Defaults true. */
    scPwdEligible?: boolean;
  }[];
  /** SC/PWD cardholder, when the discount is applied at placement. */
  scPwd?: ScPwdHolder;
}

/**
 * Cashier payment request. Optionally applies an SC/PWD discount at pay time;
 * `excludedItemIds` flags order lines (alcohol/tobacco) that must not receive it.
 */
export interface PayOrderRequest {
  scPwd?: ScPwdHolder;
  excludedItemIds?: string[];
}

export interface UpdateOrderStatusRequest {
  status: OrderStatus;
  /** Required when status is VOIDED. */
  voidReason?: string;
}

export type OrderResponse = ApiOk<Order>;
export type OrderListResponse = ApiOk<Order[]>;

// --- inventory ---

export type StockListResponse = ApiOk<StockLevel[]>;
export type StockMovementListResponse = ApiOk<StockMovement[]>;

export interface RestockRequest {
  productId: string;
  /** Positive quantity to add to the current level. */
  quantity: number;
}

// --- gateway: admin dashboard aggregates ---

export interface SalesSummary {
  todayTotalCents: Cents;
  todayOrderCount: number;
  topItems: { productId: string; name: string; quantitySold: number }[];
  /** Last 7 days, oldest first. */
  dailyTotals: { date: string; totalCents: Cents; orderCount: number }[];
}

export type SalesSummaryResponse = ApiOk<SalesSummary>;

/** Inventory row joined with catalog name/threshold for the admin page. */
export interface AdminStockRow {
  productId: string;
  name: string;
  quantity: number;
  lowStockThreshold: number;
  lowStock: boolean;
}

export type AdminStockResponse = ApiOk<AdminStockRow[]>;

// --- identity: authentication ---

export interface LoginRequest {
  username: string;
  password: string;
}

/** The authenticated employee, safe to expose to the web client. */
export interface AuthUser {
  id: string;
  username: string;
  role: Role;
}

/**
 * Issued by identity on login/refresh. `accessToken` is a short-lived signed JWT
 * the gateway verifies locally; `refreshToken` is an opaque rotating credential
 * exchanged at /auth/refresh for a new pair.
 */
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export type LoginResponse = ApiOk<AuthTokens>;

export interface RefreshRequest {
  refreshToken: string;
}

export type RefreshResponse = ApiOk<AuthTokens>;

export interface LogoutRequest {
  refreshToken: string;
}

/** Identity decoded from the access JWT, returned by GET /api/auth/me. */
export type MeResponse = ApiOk<AuthUser>;

/**
 * Claims embedded in the access JWT. `sub` is the userId. Signed by identity,
 * verified locally by the gateway — the shape lives here so the two sides can't
 * drift. (JWT also carries standard `iat` / `exp` added by the signer.)
 */
export interface AccessTokenClaims {
  sub: string;
  username: string;
  role: Role;
}
