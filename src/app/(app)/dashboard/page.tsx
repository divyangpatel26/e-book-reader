import { PageContainer } from "@/components/page-header";
import { DashboardView } from "./dashboard-view";

export const metadata = { title: "Home" };

export default function DashboardPage() {
  return (
    <PageContainer>
      <DashboardView />
    </PageContainer>
  );
}
