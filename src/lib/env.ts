import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(16),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  FILE_SIGNING_SECRET: z.string().min(16),
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
  STORAGE_DRIVER: z.enum(["local", "s3", "blob"]).optional(),
  STORAGE_LOCAL_DIR: z.string().default("./storage"),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional().default("us-east-1"),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  /** "stream": upload through the app server; "presigned": browser → storage directly (needed on Vercel); "auto": presigned when STORAGE_DRIVER=s3 */
  UPLOAD_MODE: z.enum(["auto", "stream", "presigned"]).default("auto"),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(200),
  MAX_PDF_PAGES: z.coerce.number().int().positive().default(5000),
  SMTP_HOST: z.string().optional().default(""),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASSWORD: z.string().optional().default(""),
  MAIL_FROM: z.string().default("Folio <no-reply@folio.local>"),
});

/**
 * `next build` imports server modules to collect page data, but secrets are
 * runtime configuration (they may not exist at build time on Vercel). During the
 * build phase only, missing required values get inert placeholders; at runtime
 * validation is strict and fails loudly.
 */
const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";
const BUILD_PLACEHOLDERS = {
  DATABASE_URL: "postgresql://build:build@localhost:5432/build",
  BETTER_AUTH_SECRET: "build-phase-placeholder-secret",
  FILE_SIGNING_SECRET: "build-phase-placeholder-secret",
};

function firstUrl(...candidates: (string | undefined)[]) {
  for (const c of candidates) if (c) return c.startsWith("http") ? c : `https://${c}`;
  return undefined;
}

const raw = {
  ...(isBuildPhase ? BUILD_PLACEHOLDERS : {}),
  ...Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v !== "")),
  // On Vercel, fall back to the deployment's own URL when BETTER_AUTH_URL isn't set.
  BETTER_AUTH_URL:
    process.env.BETTER_AUTH_URL ||
    firstUrl(process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : undefined, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL) ||
    "http://localhost:3000",
};

const parsed = schema.safeParse(raw);
if (!parsed.success) {
  const missing = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
  throw new Error(`Invalid or missing environment variables: ${missing}. See .env.example.`);
}
const base = parsed.data;

/**
 * Storage default: Neon Object Storage when `neon env pull` provided its AWS_* S3
 * credentials, else Vercel Blob when a Blob store is connected, else the local filesystem.
 */
const neonStorage = Boolean(process.env.AWS_ENDPOINT_URL_S3 && process.env.AWS_ACCESS_KEY_ID);
const storageDriver: "local" | "s3" | "blob" =
  base.STORAGE_DRIVER ?? (neonStorage ? "s3" : process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local");

if (!isBuildPhase && process.env.VERCEL && storageDriver === "local") {
  console.error("[env] STORAGE_DRIVER=local cannot persist files on Vercel. Connect a private Vercel Blob store or configure S3.");
}

export const env = {
  ...base,
  STORAGE_DRIVER: storageDriver,
  // S3 settings fall back to the AWS-standard variables Neon injects (bucket "uploads" from neon.ts).
  S3_BUCKET: base.S3_BUCKET ?? (neonStorage ? "uploads" : undefined),
  S3_ENDPOINT: base.S3_ENDPOINT ?? process.env.AWS_ENDPOINT_URL_S3,
  S3_REGION: process.env.S3_REGION ?? process.env.AWS_REGION ?? base.S3_REGION,
  S3_ACCESS_KEY_ID: base.S3_ACCESS_KEY_ID ?? process.env.AWS_ACCESS_KEY_ID,
  S3_SECRET_ACCESS_KEY: base.S3_SECRET_ACCESS_KEY ?? process.env.AWS_SECRET_ACCESS_KEY,
  // Neon Object Storage only supports path-style addressing.
  S3_FORCE_PATH_STYLE: base.S3_FORCE_PATH_STYLE || (neonStorage && !base.S3_ENDPOINT),
};

/** Every origin this deployment is reachable at (for auth origin checks). */
export const appOrigins = [
  env.BETTER_AUTH_URL,
  firstUrl(process.env.VERCEL_URL),
  firstUrl(process.env.VERCEL_BRANCH_URL),
  firstUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL),
].filter((o): o is string => Boolean(o)).map((o) => new URL(o).origin);

export const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const maxUploadBytes = env.MAX_UPLOAD_MB * 1024 * 1024;
export const uploadMode: "stream" | "presigned" | "blob" =
  env.STORAGE_DRIVER === "blob"
    ? "blob"
    : env.UPLOAD_MODE === "auto"
      ? env.STORAGE_DRIVER === "s3"
        ? "presigned"
        : "stream"
      : env.UPLOAD_MODE;
