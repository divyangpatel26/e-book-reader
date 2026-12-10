import { Suspense } from "react";
import { RegisterForm } from "@/components/auth/auth-forms";
import { googleEnabled } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm googleEnabled={googleEnabled} />
    </Suspense>
  );
}
