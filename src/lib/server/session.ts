import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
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

/** For admin pages: non-admins get a 404 so the panel's existence isn't revealed. */
export async function requireAdmin() {
  const session = await getServerSession();
  if (!session) redirect("/login?next=/admin");
  if (session.user.role !== "admin") notFound();
  return session.user;
}
