import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Compact HMAC-signed, expiring tokens for private file access
 * (used by the local storage driver; S3 uses native presigned URLs).
 */
export interface FileTokenPayload {
  key: string;
  contentType: string;
  fileName?: string;
}

interface SignedPayload extends FileTokenPayload {
  exp: number; // unix seconds
}

function secret() {
  const s = process.env.FILE_SIGNING_SECRET;
  if (!s || s.length < 16) throw new Error("FILE_SIGNING_SECRET is not configured");
  return s;
}

function sign(data: string) {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function createFileToken(payload: FileTokenPayload, expiresInSeconds: number, now = Date.now()) {
  const body: SignedPayload = { ...payload, exp: Math.floor(now / 1000) + expiresInSeconds };
  const data = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function verifyFileToken(token: string, now = Date.now()): FileTokenPayload | null {
  const [data, sig] = token.split(".");
  if (!data || !sig) return null;
  const expected = Buffer.from(sign(data));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const body = JSON.parse(Buffer.from(data, "base64url").toString()) as SignedPayload;
    if (typeof body.exp !== "number" || body.exp * 1000 < now) return null;
    return { key: body.key, contentType: body.contentType, fileName: body.fileName };
  } catch {
    return null;
  }
}
