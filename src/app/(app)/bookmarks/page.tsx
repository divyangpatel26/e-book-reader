import { PageContainer, PageHeader } from "@/components/page-header";
import { BookmarksView } from "./bookmarks-view";

export const metadata = { title: "Bookmarks" };

export default function BookmarksPage() {
  return (
    <PageContainer>
      <PageHeader title="Bookmarks" description="Places you marked to come back to — separate from your automatically saved reading position." />
      <BookmarksView />
    </PageContainer>
  );
}
