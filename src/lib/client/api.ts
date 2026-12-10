"use client";

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
  get isNetwork() {
    return this.status === 0;
  }
}

/** fetch wrapper for our JSON API: unwraps `{ data }` and throws ApiClientError on `{ error }`. */
export async function api<T>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const bodyText = json !== undefined ? JSON.stringify(json) : undefined;
  const method = (rest.method ?? "GET").toUpperCase();
  let res: Response;
  try {
    res = await fetch(url, {
      // Small writes (favorite, rename, notes…) complete even if the user navigates away.
      keepalive: method !== "GET" && (bodyText?.length ?? 0) < 60_000,
      ...rest,
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: bodyText ?? rest.body,
      credentials: "same-origin",
    });
  } catch (e) {
    throw new ApiClientError(0, "network", "You appear to be offline.", e);
  }
  const text = await res.text();
  let body: { data?: T; error?: { code: string; message: string; details?: unknown } } = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    // non-JSON (e.g. proxy error page)
  }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !url.includes("/api/auth")) {
      window.dispatchEvent(new CustomEvent("folio:unauthorized"));
    }
    throw new ApiClientError(res.status, body.error?.code ?? "http_error", body.error?.message ?? res.statusText, body.error?.details);
  }
  return body.data as T;
}

export function errorMessage(e: unknown) {
  if (e instanceof ApiClientError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
