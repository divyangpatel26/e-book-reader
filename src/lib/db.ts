import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  // Neon: DATABASE_URL is the pooled connection string (PgBouncer), ideal for serverless.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: process.env.VERCEL ? 5 : 10 });
  // On Vercel Fluid compute, close idle connections before the instance suspends (no-op elsewhere).
  attachDatabasePool(pool);
  return new PrismaClient({ adapter: new PrismaPg(pool) });
}

export const db = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
