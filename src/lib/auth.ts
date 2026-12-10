import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { APIError } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { db } from "./db";
import { appOrigins, env, googleEnabled } from "./env";
import { sendMail } from "./mail";
import { getRegistrationMode, REGISTRATION_MESSAGES } from "./server/settings";
import { deleteUserFiles } from "./storage/cleanup";

const onVercel = Boolean(process.env.VERCEL);

/**
 * Base URL: an explicit BETTER_AUTH_URL wins (set it to the production domain).
 * On Vercel without it, production uses the project's production domain and
 * previews let Better Auth infer the URL from each request, so every preview URL
 * (branch alias or per-deployment URL) works without configuration.
 */
function authBaseURL() {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;
  if (!onVercel) return env.BETTER_AUTH_URL; // local default http://localhost:3000
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return undefined; // inferred from the request
}

export const auth = betterAuth({
  baseURL: authBaseURL(),
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),
  trustedOrigins: [...new Set(appOrigins)],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 60 * 60,
    sendResetPassword: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: "Reset your Folio password",
        text: `Hi ${user.name},\n\nUse the link below to choose a new password. It expires in one hour.\n\n${url}\n\nIf you didn't ask for this, you can ignore this email.`,
      });
    },
  },
  socialProviders: googleEnabled
    ? {
        google: {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
        },
      }
    : undefined,
  session: {
    // Persistent login: 30 days, refreshed daily while in use.
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // No cookie cache: every request checks the session in Postgres (a few ms, since the
    // app runs next to Neon), so bans and "sign out everywhere" take effect immediately.
  },
  user: {
    deleteUser: { enabled: true },
    additionalFields: {
      // false while awaiting admin approval (registration mode APPROVAL); never client-settable
      approved: { type: "boolean", required: false, defaultValue: true, input: false },
    },
  },
  databaseHooks: {
    session: {
      create: {
        // Accounts awaiting approval can't get a session (covers email and Google sign-in).
        // Admin impersonation is allowed so admins can inspect a pending account.
        before: async (session, ctx) => {
          if (ctx?.path?.startsWith("/admin/")) return;
          const user = await db.user.findUnique({ where: { id: session.userId }, select: { approved: true } });
          if (user && !user.approved) throw new APIError("FORBIDDEN", { message: REGISTRATION_MESSAGES.pending, code: "ACCOUNT_PENDING_APPROVAL" });
        },
      },
    },
    user: {
      create: {
        // Registration control. Accounts created by an admin are always allowed and approved.
        before: async (user, ctx) => {
          if (ctx?.path?.startsWith("/admin/")) return { data: { ...user, approved: true } };
          const mode = await getRegistrationMode();
          if (mode === "CLOSED") throw new APIError("FORBIDDEN", { message: REGISTRATION_MESSAGES.closed, code: "REGISTRATION_CLOSED" });
          return { data: { ...user, approved: mode !== "APPROVAL" } };
        },
      },
      delete: {
        // Runs for self-deletion and admin removal alike: remove the user's stored PDFs/covers.
        after: async (user) => {
          await deleteUserFiles(user.id).catch((e) => console.error("[auth] file cleanup failed", user.id, e));
        },
      },
    },
  },
  rateLimit: {
    // Set AUTH_RATE_LIMIT=off only for automated test runs.
    enabled: process.env.AUTH_RATE_LIMIT !== "off",
    // Counters live in Postgres (auth_rate_limits) so every serverless instance shares them.
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
      "/sign-up/email": { window: 60, max: 5 },
      "/request-password-reset": { window: 60, max: 3 },
    },
  },
  advanced: {
    useSecureCookies: onVercel || env.BETTER_AUTH_URL.startsWith("https://"),
    ipAddress: {
      // Vercel overwrites these with the real client IP (single value, not client-spoofable).
      // x-forwarded-for can hold several addresses, which Better Auth skips for rate limiting.
      ipAddressHeaders: onVercel ? ["x-vercel-forwarded-for", "x-real-ip"] : ["x-forwarded-for"],
    },
  },
  plugins: [
    admin({
      defaultRole: "user",
      adminRoles: ["admin"],
      impersonationSessionDuration: 60 * 60, // 1 hour
      bannedUserMessage: "This account has been suspended. Contact the site administrator.",
    }),
    nextCookies(), // keep last
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
