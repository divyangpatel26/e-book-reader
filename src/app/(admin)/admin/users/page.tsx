import { Suspense } from "react";
import { AdminUsers } from "@/components/admin/admin-users";

export const metadata = { title: "Users · Admin" };

export default function AdminUsersPage() {
  return (
    <Suspense>
      <AdminUsers />
    </Suspense>
  );
}
