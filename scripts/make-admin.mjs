#!/usr/bin/env node
// Grants (or revokes) the admin role for an existing account.
//   node scripts/make-admin.mjs you@example.com          → make admin
//   node scripts/make-admin.mjs you@example.com --revoke → back to reader
// Uses DATABASE_URL_UNPOOLED/DATABASE_URL from .env (point it at the right Neon branch!).
import "dotenv/config";
import pg from "pg";

const [email, flag] = process.argv.slice(2);
if (!email) {
  console.error("Usage: node scripts/make-admin.mjs <email> [--revoke]");
  process.exit(1);
}
const url = (process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "").replace("sslmode=require", "sslmode=verify-full");
const client = new pg.Client({ connectionString: url });
await client.connect();
const role = flag === "--revoke" ? "user" : "admin";
const res = await client.query("UPDATE users SET role = $1, updated_at = now() WHERE lower(email) = lower($2) RETURNING email, role", [role, email]);
await client.end();
if (!res.rowCount) {
  console.error(`No account with email ${email}. Sign up first, then run this again.`);
  process.exit(1);
}
console.log(`${res.rows[0].email} is now: ${res.rows[0].role}${process.env.NEON_BRANCH ? ` (Neon branch: ${process.env.NEON_BRANCH})` : ""}`);
