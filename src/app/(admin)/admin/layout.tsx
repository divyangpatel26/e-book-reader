import { AppShell } from "@/components/shell/app-shell";
import { PageContainer } from "@/components/page-header";
import { getServerSession } from "@/lib/server/session";
import { notFound, redirect } from "next/navigation";
import { AdminTabs } from "./admin-tabs";

export const metadata = { title: "Admin" };

/**
 * Lives outside the (app) group on purpose: (app) has a loading boundary that starts
 * streaming before nested layouts run, which would turn notFound() into a 200 response.
 * Here the role check runs before anything is sent, so non-admins get a real 404.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect("/login?next=/admin");
  if (session.user.role !== "admin" || session.session.impersonatedBy) notFound();
  const { user } = session;
  return (
    <AppShell user={{ id: user.id, name: user.name, email: user.email, image: user.image, role: user.role ?? "user" }}>
      <PageContainer>
        <div className="mb-6">
          <p className="text-sm font-medium tracking-[0.16em] text-primary uppercase">Administration</p>
          <h1 className="mt-1 font-serif text-3xl font-medium tracking-tight md:text-4xl">Admin panel</h1>
        </div>
        <AdminTabs />
        {children}
      </PageContainer>
    </AppShell>
  );
}
