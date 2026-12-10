import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(16),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  FILE_SIGNING_SECRET: z.string().min(16),
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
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

export const env = schema.parse(process.env);

export const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const maxUploadBytes = env.MAX_UPLOAD_MB * 1024 * 1024;
export const uploadMode: "stream" | "presigned" =
  env.UPLOAD_MODE === "auto" ? (env.STORAGE_DRIVER === "s3" ? "presigned" : "stream") : env.UPLOAD_MODE;
