import { errorResponse } from "@/lib/api";
import { verifyFileToken } from "@/lib/signed-url";
import { storage } from "@/lib/storage";

/**
 * GET /api/files/:token — serves a privately stored file for a valid, unexpired
 * HMAC token (local storage driver). Supports Range requests so pdf.js can load
 * large books progressively instead of downloading the whole file first.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const payload = verifyFileToken(token);
  if (!payload) return errorResponse(403, "invalid_token", "This link is invalid or has expired.");

  const s = storage();
  const total = await s.size(payload.key);
  if (total === null) return errorResponse(404, "not_found", "File not found");

  const baseHeaders: Record<string, string> = {
    "Content-Type": payload.contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": payload.fileName
      ? `inline; filename*=UTF-8''${encodeURIComponent(payload.fileName)}`
      : "inline",
  };

  const range = req.headers.get("range");
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (!m[1] && !m[2])) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
    }
    let start: number;
    let end: number;
    if (!m[1]) {
      start = Math.max(0, total - Number(m[2]));
      end = total - 1;
    } else {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
    }
    if (start > end || start >= total) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
    }
    const obj = await s.get(payload.key, { start, end });
    if (!obj) return errorResponse(404, "not_found", "File not found");
    return new Response(obj.body, {
      status: 206,
      headers: { ...baseHeaders, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) },
    });
  }

  const obj = await s.get(payload.key);
  if (!obj) return errorResponse(404, "not_found", "File not found");
  return new Response(obj.body, { status: 200, headers: { ...baseHeaders, "Content-Length": String(total) } });
}
