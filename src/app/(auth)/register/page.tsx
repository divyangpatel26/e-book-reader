import { Suspense } from "react";
import { RegisterForm } from "@/components/auth/auth-forms";
import { googleEnabled } from "@/lib/env";
import { getRegistrationMode } from "@/lib/server/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create account" };

export default async function RegisterPage() {
  const mode = await getRegistrationMode();
  return (
    <Suspense>
      <RegisterForm googleEnabled={googleEnabled} mode={mode} />
    </Suspense>
  );
}
