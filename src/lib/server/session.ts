import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "../auth";

export async function getServerSession() {
  return auth.api.getSession({ headers: await headers() });
}

/** For server components/layouts: the signed-in user, or a redirect to /login. */
export async function requireUser(next?: string) {
  const session = await getServerSession();
  if (!session) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return session.user;
}
