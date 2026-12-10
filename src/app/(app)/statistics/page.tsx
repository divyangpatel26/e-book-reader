import { PageContainer, PageHeader } from "@/components/page-header";
import { StatisticsView } from "./statistics-view";

export const metadata = { title: "Reading Statistics" };

export default function Page() {
  return (
    <PageContainer>
      <PageHeader title="Reading Statistics" description="Active reading time, streaks and progress — the timer pauses when you step away." />
      <StatisticsView />
    </PageContainer>
  );
}
