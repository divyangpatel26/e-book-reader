import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  // Neon: DATABASE_URL is the pooled connection string (PgBouncer), ideal for serverless.
  const pool = new Pool({
    // Neon URLs say sslmode=require; verify-full keeps the same checks without pg's deprecation warning.
    connectionString: process.env.DATABASE_URL?.replace("sslmode=require", "sslmode=verify-full"),
    max: process.env.VERCEL ? 5 : 10,
  });
  // An idle connection dropping (e.g. Neon scaling the compute to zero) must not crash the process.
  pool.on("error", (error) => console.error("[db] idle client error", error.message));
  // On Vercel Fluid compute, close idle connections before the instance suspends (no-op elsewhere).
  attachDatabasePool(pool);
  return new PrismaClient({ adapter: new PrismaPg(pool) });
}

export const db = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
