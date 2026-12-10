import { Suspense } from "react";
import { LibraryView } from "@/components/library/library-view";
import { PageContainer, PageHeader } from "@/components/page-header";

export const metadata = { title: "Favorites" };

const base = { favorite: "true" };

export default function FavoritesPage() {
  return (
    <PageContainer>
      <PageHeader title="Favorites" description="The books you keep coming back to." />
      <Suspense>
        <LibraryView base={base} emptyTitle="No favorites yet" emptyBody="Tap the heart on any book to keep it here." />
      </Suspense>
    </PageContainer>
  );
}
