import "server-only";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { del as blobDel, get as blobGet, head as blobHead, list as blobList, put as blobPut } from "@vercel/blob";
import { env } from "../env";
import { createFileToken } from "../signed-url";

export interface ByteRange {
  start: number;
  end: number; // inclusive
}

export interface StoredObject {
  body: ReadableStream<Uint8Array>;
  size: number;
  contentLength: number;
  contentType: string;
}

/** Storage backends are private; files are only reachable through signed, expiring URLs. */
export interface StorageDriver {
  putFile(key: string, filePath: string, contentType: string): Promise<void>;
  putBuffer(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string, range?: ByteRange): Promise<StoredObject | null>;
  size(key: string): Promise<number | null>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
  signedUrl(key: string, opts: { expiresInSeconds: number; contentType: string; fileName?: string }): Promise<string>;
  /** Presigned direct-upload URL (S3-compatible drivers only). */
  presignUpload?(key: string, opts: { contentType: string; contentLength: number; expiresInSeconds: number }): Promise<string>;
}

// ── Local filesystem driver (development / single-server self-hosting) ──

class LocalStorage implements StorageDriver {
  constructor(private root: string) {}

  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    // Guard against path traversal in keys.
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Invalid storage key");
    return full;
  }

  async putFile(key: string, filePath: string) {
    const dest = this.resolve(key);
    await mkdir(path.dirname(dest), { recursive: true });
    await pipeline(createReadStream(filePath), createWriteStream(dest));
  }

  async putBuffer(key: string, data: Buffer) {
    const dest = this.resolve(key);
    await mkdir(path.dirname(dest), { recursive: true });
    await pipeline(Readable.from(data), createWriteStream(dest));
  }

  async get(key: string, range?: ByteRange): Promise<StoredObject | null> {
    const full = this.resolve(key);
    const s = await stat(full).catch(() => null);
    if (!s) return null;
    const stream = createReadStream(full, range ? { start: range.start, end: range.end } : undefined);
    return {
      body: Readable.toWeb(stream) as ReadableStream<Uint8Array>,
      size: s.size,
      contentLength: range ? range.end - range.start + 1 : s.size,
      contentType: contentTypeFor(key),
    };
  }

  async size(key: string) {
    const s = await stat(this.resolve(key)).catch(() => null);
    return s ? s.size : null;
  }

  async delete(key: string) {
    await unlink(this.resolve(key)).catch(() => undefined);
  }

  async deletePrefix(prefix: string) {
    await rm(this.resolve(prefix), { recursive: true, force: true });
  }

  async signedUrl(key: string, opts: { expiresInSeconds: number; contentType: string; fileName?: string }) {
    const token = createFileToken({ key, contentType: opts.contentType, fileName: opts.fileName }, opts.expiresInSeconds);
    return `/api/files/${token}`;
  }
}

// ── S3-compatible driver (Amazon S3, Supabase Storage S3 API, Cloudflare R2, MinIO) ──

class S3Storage implements StorageDriver {
  private client: S3Client;
  constructor(private bucket: string) {
    this.client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      // Without this the SDK embeds a checksum of an *empty* body into presigned
      // PUT URLs, and browser uploads fail with BadDigest.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials:
        env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
          ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY }
          : undefined,
    });
  }

  async putFile(key: string, filePath: string, contentType: string) {
    const { size } = await stat(filePath);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: createReadStream(filePath),
        ContentLength: size,
        ContentType: contentType,
      }),
    );
  }

  async putBuffer(key: string, data: Buffer, contentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: contentType }));
  }

  async get(key: string, range?: ByteRange): Promise<StoredObject | null> {
    try {
      const out = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Range: range ? `bytes=${range.start}-${range.end}` : undefined,
        }),
      );
      const total = out.ContentRange ? Number(out.ContentRange.split("/")[1]) : Number(out.ContentLength ?? 0);
      return {
        body: out.Body!.transformToWebStream() as ReadableStream<Uint8Array>,
        size: total,
        contentLength: Number(out.ContentLength ?? 0),
        contentType: out.ContentType ?? contentTypeFor(key),
      };
    } catch (e) {
      if ((e as { name?: string }).name === "NoSuchKey") return null;
      throw e;
    }
  }

  async size(key: string) {
    try {
      const out = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return Number(out.ContentLength ?? 0);
    } catch {
      return null;
    }
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async deletePrefix(prefix: string) {
    let token: string | undefined;
    do {
      const list = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }),
      );
      const keys = (list.Contents ?? []).map((o) => ({ Key: o.Key! }));
      if (keys.length) {
        await this.client.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys } }));
      }
      token = list.IsTruncated ? list.NextContinuationToken : undefined;
    } while (token);
  }

  async presignUpload(key: string, opts: { contentType: string; contentLength: number; expiresInSeconds: number }) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: opts.contentType, ContentLength: opts.contentLength }),
      { expiresIn: opts.expiresInSeconds },
    );
  }

  async signedUrl(key: string, opts: { expiresInSeconds: number; contentType: string; fileName?: string }) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: opts.contentType,
        ResponseContentDisposition: opts.fileName
          ? `inline; filename*=UTF-8''${encodeURIComponent(opts.fileName)}`
          : undefined,
      }),
      { expiresIn: opts.expiresInSeconds },
    );
  }
}

// ── Vercel Blob driver (private store; OIDC credentials injected by Vercel) ──

class VercelBlobStorage implements StorageDriver {
  private opts = { access: "private" as const };

  async putFile(key: string, filePath: string, contentType: string) {
    const { createReadStream } = await import("node:fs");
    const { size } = await stat(filePath);
    await blobPut(key, Readable.toWeb(createReadStream(filePath)) as ReadableStream, {
      ...this.opts,
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      multipart: size > 50 * 1024 * 1024,
    });
  }

  async putBuffer(key: string, data: Buffer, contentType: string) {
    await blobPut(key, data, { ...this.opts, contentType, addRandomSuffix: false, allowOverwrite: true });
  }

  async get(key: string, range?: ByteRange): Promise<StoredObject | null> {
    const res = await blobGet(key, { ...this.opts, headers: range ? { Range: `bytes=${range.start}-${range.end}` } : undefined }).catch(() => null);
    if (!res || !res.stream) return null;
    const total = (range ? await this.size(key) : res.blob.size) ?? 0;
    let body: ReadableStream<Uint8Array> = res.stream;
    // If the origin ignored the Range header (no Content-Range), slice the stream ourselves.
    if (range && !res.headers.get("content-range")) body = sliceStream(body, range.start, range.end);
    return {
      body,
      size: total,
      contentLength: range ? range.end - range.start + 1 : total,
      contentType: res.blob.contentType ?? contentTypeFor(key),
    };
  }

  async size(key: string) {
    try {
      return (await blobHead(key)).size;
    } catch {
      return null;
    }
  }

  async delete(key: string) {
    await blobDel(key).catch(() => undefined);
  }

  async deletePrefix(prefix: string) {
    let cursor: string | undefined;
    do {
      const page = await blobList({ prefix, cursor, limit: 1000 });
      if (page.blobs.length) await blobDel(page.blobs.map((b) => b.url));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }

  /** Served through /api/files (same-origin, Range-capable), so no CDN CORS setup is needed. */
  async signedUrl(key: string, opts: { expiresInSeconds: number; contentType: string; fileName?: string }) {
    const token = createFileToken({ key, contentType: opts.contentType, fileName: opts.fileName }, opts.expiresInSeconds);
    return `/api/files/${token}`;
  }
}

function sliceStream(src: ReadableStream<Uint8Array>, start: number, end: number): ReadableStream<Uint8Array> {
  let pos = 0;
  const reader = src.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done || pos > end) {
          controller.close();
          await reader.cancel().catch(() => undefined);
          return;
        }
        const chunkStart = pos;
        pos += value.length;
        if (pos <= start) continue;
        controller.enqueue(value.subarray(Math.max(0, start - chunkStart), Math.min(value.length, end - chunkStart + 1)));
        return;
      }
    },
    cancel: () => reader.cancel(),
  });
}

function contentTypeFor(key: string) {
  if (key.endsWith(".pdf")) return "application/pdf";
  if (key.endsWith(".jpg")) return "image/jpeg";
  if (key.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

let driver: StorageDriver | null = null;

export function storage(): StorageDriver {
  if (driver) return driver;
  if (env.STORAGE_DRIVER === "blob") {
    driver = new VercelBlobStorage();
  } else if (env.STORAGE_DRIVER === "s3") {
    if (!env.S3_BUCKET) throw new Error("S3_BUCKET is required when STORAGE_DRIVER=s3");
    driver = new S3Storage(env.S3_BUCKET);
  } else {
    driver = new LocalStorage(path.resolve(env.STORAGE_LOCAL_DIR));
  }
  return driver;
}

export const storageKeys = {
  userPrefix: (userId: string) => `users/${userId}/`,
  bookPrefix: (userId: string, bookId: string) => `users/${userId}/books/${bookId}/`,
  original: (userId: string, bookId: string) => `users/${userId}/books/${bookId}/original.pdf`,
  cover: (userId: string, bookId: string) => `users/${userId}/books/${bookId}/cover.jpg`,
};
