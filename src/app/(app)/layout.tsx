import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { getServerSession } from "@/lib/server/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect("/login");
  const { user } = session;
  return (
    <AppShell
      user={{ id: user.id, name: user.name, email: user.email, image: user.image, role: user.role ?? "user" }}
      impersonatedBy={session.session.impersonatedBy ?? null}
    >
      {children}
    </AppShell>
  );
}
