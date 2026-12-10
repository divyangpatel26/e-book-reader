import { CollectionsView } from "@/components/collections/collections-view";
import { PageContainer, PageHeader } from "@/components/page-header";

export const metadata = { title: "Collections" };

export default function CollectionsPage() {
  return (
    <PageContainer>
      <PageHeader title="Collections" description="Your shelves, organised your way." />
      <CollectionsView />
    </PageContainer>
  );
}
