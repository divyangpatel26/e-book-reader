import { PageContainer, PageHeader } from "@/components/page-header";
import { GoalsView } from "./goals-view";

export const metadata = { title: "Reading Goals" };

export default function Page() {
  return (
    <PageContainer>
      <PageHeader title="Reading Goals" description="Gentle targets that build a habit." />
      <GoalsView />
    </PageContainer>
  );
}
