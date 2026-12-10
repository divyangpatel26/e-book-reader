import { notFound } from "next/navigation";
import { z } from "zod";
import { PageContainer } from "@/components/page-header";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/server/session";
import { CollectionDetail } from "./collection-detail";

export const metadata = { title: "Collection" };

export default async function CollectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/collections/${id}`);
  if (!z.string().uuid().safeParse(id).success) notFound();
  if (!(await db.collection.count({ where: { id, userId: user.id } }))) notFound();
  return (
    <PageContainer>
      <CollectionDetail id={id} />
    </PageContainer>
  );
}
