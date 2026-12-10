import { Suspense } from "react";
import { AdminBooks } from "@/components/admin/admin-books";

export const metadata = { title: "Books · Admin" };

export default function AdminBooksPage() {
  return (
    <Suspense>
      <AdminBooks />
    </Suspense>
  );
}
