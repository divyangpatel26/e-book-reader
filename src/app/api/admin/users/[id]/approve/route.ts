import { ApiError, ok, route } from "@/lib/api";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mail";

/** POST /api/admin/users/:id/approve — let a pending account sign in, and tell them by email. */
export const POST = route<{ id: string }>(
  async (_req, { params }) => {
    const user = await db.user.findUnique({ where: { id: params.id }, select: { id: true, email: true, name: true, approved: true } });
    if (!user) throw new ApiError(404, "not_found", "User not found");
    if (!user.approved) {
      await db.user.update({ where: { id: user.id }, data: { approved: true } });
      await sendMail({
        to: user.email,
        subject: "Your Folio account is approved",
        text: `Hi ${user.name},\n\nYour Folio account has been approved. You can sign in now:\n\n${env.BETTER_AUTH_URL}/login\n\nHappy reading!`,
      }).catch((e) => console.error("[approve] email failed", e));
    }
    return ok({ approved: true });
  },
  { admin: true, rateLimit: 120 },
);
