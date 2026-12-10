// Applies pending Prisma migrations during Vercel builds (uses Neon's direct
// DATABASE_URL_UNPOOLED via prisma.config.ts). Skipped locally and when no
// database is configured, so a first deploy without Neon still builds.
import { execSync } from "node:child_process";

if (!process.env.VERCEL) process.exit(0);
if (!process.env.DATABASE_URL && !process.env.DATABASE_URL_UNPOOLED) {
  console.warn("[migrate] No DATABASE_URL on this Vercel build — skipping migrations. Connect Neon to the project.");
  process.exit(0);
}
console.log("[migrate] prisma migrate deploy");
execSync("npx prisma migrate deploy", { stdio: "inherit" });
