import "server-only";
import { db } from "../db";

export type RegistrationMode = "OPEN" | "APPROVAL" | "CLOSED";

/** The single settings row; created with defaults on first read. */
export async function getSettings() {
  return db.appSettings.upsert({ where: { id: "global" }, create: { id: "global" }, update: {} });
}

export async function getRegistrationMode(): Promise<RegistrationMode> {
  const row = await db.appSettings.findUnique({ where: { id: "global" }, select: { registrationMode: true } });
  return row?.registrationMode ?? "OPEN";
}

export const REGISTRATION_MESSAGES = {
  closed: "New sign-ups are currently closed. Contact the site administrator for access.",
  pending: "Your account is waiting for an administrator to approve it. You'll be able to sign in once it's approved.",
} as const;
