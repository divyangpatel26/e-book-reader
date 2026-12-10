import { AppShell } from "@/components/shell/app-shell";
import { requireUser } from "@/lib/server/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return <AppShell user={{ id: user.id, name: user.name, email: user.email, image: user.image }}>{children}</AppShell>;
}
