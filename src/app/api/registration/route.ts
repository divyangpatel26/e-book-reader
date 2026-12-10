import { NextResponse } from "next/server";
import { getRegistrationMode } from "@/lib/server/settings";

/** GET /api/registration — public: whether sign-ups are open, need approval, or closed. */
export async function GET() {
  return NextResponse.json({ data: { mode: await getRegistrationMode() } }, { headers: { "Cache-Control": "no-store" } });
}
