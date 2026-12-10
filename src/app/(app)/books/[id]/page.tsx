import { notFound } from "next/navigation";
import { z } from "zod";
import { PageContainer } from "@/components/page-header";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/server/session";
import { BookDetails } from "./book-details";

export const metadata = { title: "Book details" };

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/books/${id}`);
  if (!z.string().uuid().safeParse(id).success) notFound();
  if (!(await db.book.count({ where: { id, userId: user.id } }))) notFound();
  return (
    <PageContainer className="max-w-5xl">
      <BookDetails id={id} />
    </PageContainer>
  );
}
