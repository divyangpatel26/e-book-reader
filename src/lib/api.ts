import "server-only";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { auth } from "./auth";
import { rateLimit } from "./rate-limit";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Resource") => new ApiError(404, "not_found", `${what} not found`);
export const badRequest = (message: string, details?: unknown) => new ApiError(400, "bad_request", message, details);

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ data }, init);
}

export function errorResponse(status: number, code: string, message: string, details?: unknown) {
  return NextResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status });
}

export interface AuthedUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

export async function getSessionUser(): Promise<AuthedUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  return { id: session.user.id, email: session.user.email, name: session.user.name, role: session.user.role ?? "user" };
}

type RouteCtx<P> = { params: Promise<P> };

interface HandlerOptions {
  /** requests per minute per user for this route (default 240) */
  rateLimit?: number;
  auth?: boolean;
  /** Only users with the "admin" role (403 otherwise). */
  admin?: boolean;
}

/**
 * Wraps a route handler with: authentication, per-user rate limiting,
 * CSRF origin check for mutating requests, and structured error responses.
 */
export function route<P = Record<string, never>>(
  fn: (req: Request, ctx: { params: P; user: AuthedUser }) => Promise<Response>,
  opts: HandlerOptions = {},
) {
  return async (req: Request, context: RouteCtx<P>) => {
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) assertSameOrigin(req);
      const user = await getSessionUser();
      if (!user) return errorResponse(401, "unauthorized", "Sign in required");
      if (opts.admin && user.role !== "admin") return errorResponse(403, "forbidden", "Admins only");
      const limit = (opts.rateLimit ?? 240) * (process.env.AUTH_RATE_LIMIT === "off" ? 100 : 1);
      const rl = rateLimit(`${user.id}:${new URL(req.url).pathname}:${req.method}`, limit, 60_000);
      if (!rl.ok) {
        return errorResponse(429, "rate_limited", "Too many requests. Please slow down.", {
          retryAfter: Math.ceil((rl.resetAt - Date.now()) / 1000),
        });
      }
      const params = (await context.params) as P;
      return await fn(req, { params, user });
    } catch (e) {
      return handleError(e);
    }
  };
}

export function handleError(e: unknown) {
  if (e instanceof ApiError) return errorResponse(e.status, e.code, e.message, e.details);
  if (e instanceof ZodError) {
    return errorResponse(422, "validation_error", "Invalid input", z.flattenError(e));
  }
  if (e instanceof SyntaxError) return errorResponse(400, "bad_json", "Malformed JSON body");
  console.error("[api] unhandled error", e);
  return errorResponse(500, "internal_error", "Something went wrong");
}

/** Session cookies are SameSite=Lax; this additionally rejects cross-site mutating requests. */
function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return; // same-origin fetch from older browsers / sendBeacon without Origin
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw new ApiError(403, "forbidden", "Cross-origin request rejected");
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(403, "forbidden", "Invalid origin");
  }
}

export async function parseJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  const body = text ? JSON.parse(text) : {};
  return schema.parse(body);
}

export function parseQuery<T extends z.ZodType>(req: Request, schema: T): z.infer<T> {
  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  return schema.parse(params);
}

export const uuid = z.string().uuid();
