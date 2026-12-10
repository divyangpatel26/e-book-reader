import { PageContainer, PageHeader } from "@/components/page-header";
import { HighlightsView } from "./highlights-view";

export const metadata = { title: "Highlights & Notes" };

export default function HighlightsPage() {
  return (
    <PageContainer>
      <PageHeader title="Highlights & Notes" description="Everything you've marked, across every book." />
      <HighlightsView />
    </PageContainer>
  );
}
