import { z } from "zod";
import { ok, parseJson, route } from "@/lib/api";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/server/settings";

/** GET /api/admin/settings — site-wide settings (registration mode) plus pending-approval count. */
export const GET = route(
  async () => {
    const [settings, pending] = await Promise.all([getSettings(), db.user.count({ where: { approved: false } })]);
    return ok({ registrationMode: settings.registrationMode, updatedAt: settings.updatedAt, updatedBy: settings.updatedBy, pendingApprovals: pending });
  },
  { admin: true },
);

/** PATCH /api/admin/settings — { registrationMode: "OPEN" | "APPROVAL" | "CLOSED" } */
export const PATCH = route(
  async (req, { user }) => {
    const body = await parseJson(req, z.object({ registrationMode: z.enum(["OPEN", "APPROVAL", "CLOSED"]) }));
    const settings = await db.appSettings.upsert({
      where: { id: "global" },
      create: { id: "global", registrationMode: body.registrationMode, updatedBy: user.email },
      update: { registrationMode: body.registrationMode, updatedBy: user.email },
    });
    return ok({ registrationMode: settings.registrationMode, updatedAt: settings.updatedAt, updatedBy: settings.updatedBy });
  },
  { admin: true, rateLimit: 30 },
);
