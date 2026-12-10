import { Suspense } from "react";
import { LibraryView } from "@/components/library/library-view";
import { PageContainer, PageHeader } from "@/components/page-header";

export const metadata = { title: "My Library" };

export default function LibraryPage() {
  return (
    <PageContainer>
      <PageHeader title="My Library" description="Every book you've uploaded. Right-click a book for more actions." />
      <Suspense>
        <LibraryView />
      </Suspense>
    </PageContainer>
  );
}
