import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

const PROTECTED = [
  "/dashboard", "/library", "/books", "/reader", "/collections", "/favorites",
  "/bookmarks", "/highlights", "/statistics", "/goals", "/settings", "/admin",
];
const AUTH_PAGES = ["/login", "/register"];

/** Origins the browser may fetch from directly: signed PDF URLs and direct uploads when using S3/Supabase. */
function storageOrigins() {
  const blob =
    process.env.STORAGE_DRIVER === "blob" ||
    (!process.env.STORAGE_DRIVER && !process.env.AWS_ENDPOINT_URL_S3 && (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN));
  // Vercel Blob direct uploads go to the Blob control API (+ object host for multipart).
  if (blob) return " https://vercel.com https://*.blob.vercel-storage.com";
  const endpoint = process.env.S3_ENDPOINT || process.env.AWS_ENDPOINT_URL_S3;
  if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== "s3") return "";
  if (!process.env.STORAGE_DRIVER && !process.env.AWS_ENDPOINT_URL_S3) return "";
  if (process.env.S3_PUBLIC_ORIGIN) return ` ${process.env.S3_PUBLIC_ORIGIN}`;
  if (endpoint) {
    try {
      return ` ${new URL(endpoint).origin}`;
    } catch {
      return "";
    }
  }
  return " https://*.amazonaws.com";
}

/** Neon Realtime WebSocket origin (wss://…), if configured. */
function realtimeOrigin() {
  try {
    return process.env.NEON_REALTIME_URL ? ` ${new URL(process.env.NEON_REALTIME_URL).origin}` : "";
  } catch {
    return "";
  }
}

function contentSecurityPolicy() {
  return [
    "default-src 'self'",
    // Next.js inline bootstrap scripts + pdf.js wasm decoders
    `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://lh3.googleusercontent.com",
    "font-src 'self' data:",
    `connect-src 'self' blob:${storageOrigins()}${realtimeOrigin()}`,
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
  ].join("; ");
}

function withCsp(res: NextResponse) {
  res.headers.set("Content-Security-Policy", contentSecurityPolicy());
  return res;
}

/**
 * Optimistic routing only (cookie presence). Every API route and server
 * component still validates the session itself — this is not the security boundary.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = Boolean(getSessionCookie(req));

  if (!hasSession && PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  if (hasSession && AUTH_PAGES.includes(pathname)) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  return withCsp(NextResponse.next());
}

export const config = {
  // Never run on API routes (uploads must stream unbuffered) or static assets.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icons|sw.js|manifest.webmanifest|pdfjs|.*\\.(?:png|jpg|svg|ico|mjs|js|html|json)$).*)"],
};
