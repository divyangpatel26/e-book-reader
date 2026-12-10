import { Suspense } from "react";
import { LoginForm } from "@/components/auth/auth-forms";
import { googleEnabled } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm googleEnabled={googleEnabled} />
    </Suspense>
  );
}
