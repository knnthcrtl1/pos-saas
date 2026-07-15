/**
 * Thin typed HTTP client for gateway → service calls. Service errors are
 * surfaced as ServiceError carrying the downstream status + envelope so routes
 * can forward them to the web client unchanged.
 */
import type { ApiErr, ApiOk } from "@pos/shared";

export class ServiceError extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: ApiErr,
  ) {
    super(body.error.message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { "content-type": "application/json", ...init?.headers },
    });
  } catch {
    throw new ServiceError(502, {
      error: { code: "UPSTREAM_DOWN", message: `Service unreachable: ${new URL(url).host}` },
    });
  }
  const body = (await res.json().catch(() => null)) as ApiOk<T> | ApiErr | null;
  if (!res.ok || body === null || "error" in (body ?? {})) {
    throw new ServiceError(
      res.ok ? 502 : res.status,
      (body as ApiErr) ?? {
        error: { code: "UPSTREAM_ERROR", message: "Invalid upstream response" },
      },
    );
  }
  return (body as ApiOk<T>).data;
}

export const http = {
  get: <T>(url: string) => request<T>(url),
  post: <T>(url: string, payload?: unknown) =>
    request<T>(url, { method: "POST", body: JSON.stringify(payload ?? {}) }),
  patch: <T>(url: string, payload: unknown) =>
    request<T>(url, { method: "PATCH", body: JSON.stringify(payload) }),
  put: <T>(url: string, payload: unknown) =>
    request<T>(url, { method: "PUT", body: JSON.stringify(payload) }),
};
