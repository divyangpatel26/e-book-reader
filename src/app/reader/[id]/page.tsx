import { notFound } from "next/navigation";
import { z } from "zod";
import { ReaderApp } from "@/components/reader/reader-app";
import { UserProvider } from "@/components/shell/user-context";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/server/session";

export const metadata = { title: "Reader" };

export default async function ReaderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/reader/${id}`);
  if (!z.string().uuid().safeParse(id).success) notFound();
  // Ownership check: another user's book id is indistinguishable from a missing one.
  const owned = await db.book.count({ where: { id, userId: user.id } });
  if (!owned) notFound();
  return (
    <UserProvider user={{ id: user.id, name: user.name, email: user.email, image: user.image }}>
      <ReaderApp bookId={id} userId={user.id} />
    </UserProvider>
  );
}
