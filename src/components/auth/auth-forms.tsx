"use client";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

function GoogleButton({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      className="h-11 w-full"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await authClient.signIn.social({ provider: "google", callbackURL: next });
        setBusy(false);
      }}
    >
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
        <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z" />
      </svg>
      Continue with Google
    </Button>
  );
}

function Divider() {
  return (
    <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
      <div className="h-px flex-1 bg-border" /> or <div className="h-px flex-1 bg-border" />
    </div>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm text-destructive">
      {message}
    </p>
  );
}

export function LoginForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [error, setError] = useState<string | null>(params.get("reset") === "ok" ? null : null);
  const [busy, setBusy] = useState(false);

  return (
    <div>
      <h1 className="font-serif text-4xl font-medium tracking-tight">Welcome back</h1>
      <p className="mt-2 text-muted-foreground">Sign in to continue reading.</p>
      {params.get("reset") === "ok" && (
        <p className="mt-6 rounded-md bg-primary/10 px-3 py-2 text-sm">Password updated. Sign in with your new password.</p>
      )}
      <div className="mt-8">
        {googleEnabled && (
          <>
            <GoogleButton next={next} />
            <Divider />
          </>
        )}
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            setBusy(true);
            setError(null);
            const { error } = await authClient.signIn.email({
              email: String(fd.get("email")),
              password: String(fd.get("password")),
              rememberMe: fd.get("remember") === "on",
            });
            setBusy(false);
            if (error) return setError(error.message ?? "Invalid email or password");
            router.replace(next);
            router.refresh();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required className="h-11" />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link href="/forgot-password" className="text-sm text-primary underline-offset-4 hover:underline">
                Forgot password?
              </Link>
            </div>
            <Input id="password" name="password" type="password" autoComplete="current-password" required className="h-11" />
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" name="remember" defaultChecked className="size-4 accent-[var(--primary)]" /> Keep me signed in
          </label>
          <FormError message={error} />
          <Button type="submit" className="h-11 w-full" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Sign in
          </Button>
        </form>
      </div>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        New to Folio?{" "}
        <Link href={`/register${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}

export function RegisterForm({ googleEnabled, mode = "OPEN" }: { googleEnabled: boolean; mode?: "OPEN" | "APPROVAL" | "CLOSED" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);

  if (mode === "CLOSED") {
    return (
      <div data-testid="registration-closed">
        <h1 className="font-serif text-4xl font-medium tracking-tight">Sign-ups are closed</h1>
        <p className="mt-3 text-muted-foreground">New accounts aren&rsquo;t being accepted right now. If you need access, contact the site administrator.</p>
        <p className="mt-8 text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  if (pending) {
    return (
      <div role="status" data-testid="registration-pending">
        <h1 className="font-serif text-4xl font-medium tracking-tight">Almost there</h1>
        <p className="mt-3 text-muted-foreground">
          Your account has been created and is waiting for an administrator to approve it. You&rsquo;ll be able to sign in once it&rsquo;s approved
          {" "}(we&rsquo;ll email you if email is set up).
        </p>
        <Button asChild variant="outline" className="mt-8">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-serif text-4xl font-medium tracking-tight">Create your library</h1>
      <p className="mt-2 text-muted-foreground">Free, private, and yours.</p>
      {mode === "APPROVAL" && (
        <p className="mt-4 rounded-md bg-amber-500/12 px-3 py-2 text-sm">New accounts are reviewed by an administrator before they can be used.</p>
      )}
      <div className="mt-8">
        {googleEnabled && (
          <>
            <GoogleButton next={next} />
            <Divider />
          </>
        )}
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const password = String(fd.get("password"));
            if (password !== String(fd.get("confirm"))) return setError("Passwords don't match.");
            setBusy(true);
            setError(null);
            const { error } = await authClient.signUp.email({
              name: String(fd.get("name")).trim(),
              email: String(fd.get("email")).trim(),
              password,
            });
            setBusy(false);
            if (error?.code === "ACCOUNT_PENDING_APPROVAL") return setPending(true);
            if (error) return setError(error.message ?? "Could not create the account");
            router.replace(next);
            router.refresh();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="name">Name</Label>
            <Input id="name" name="name" autoComplete="name" required maxLength={80} className="h-11" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required className="h-11" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required className="h-11" aria-describedby="pw-hint" />
            <p id="pw-hint" className="text-xs text-muted-foreground">At least 8 characters.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm">Confirm password</Label>
            <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required className="h-11" />
          </div>
          <FormError message={error} />
          <Button type="submit" className="h-11 w-full" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Create account
          </Button>
        </form>
      </div>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <h1 className="font-serif text-4xl font-medium tracking-tight">Reset password</h1>
      {sent ? (
        <p className="mt-4 text-muted-foreground" role="status">
          If an account exists for that email, a reset link is on its way. It expires in one hour.
        </p>
      ) : (
        <>
          <p className="mt-2 text-muted-foreground">We&rsquo;ll email you a link to choose a new one.</p>
          <form
            className="mt-8 space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              const email = String(new FormData(e.currentTarget).get("email"));
              const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
              setBusy(false);
              if (error && error.status !== 404) return setError(error.message ?? "Please try again");
              setSent(true);
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" autoComplete="email" required className="h-11" />
            </div>
            <FormError message={error} />
            <Button type="submit" className="h-11 w-full" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Send reset link
            </Button>
          </form>
        </>
      )}
      <p className="mt-8 text-center text-sm">
        <Link href="/login" className="text-primary underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(params.get("error") ? "This reset link is invalid or has expired." : null);

  return (
    <div>
      <h1 className="font-serif text-4xl font-medium tracking-tight">Choose a new password</h1>
      {!token ? (
        <p className="mt-4 text-muted-foreground">
          This reset link is invalid or has expired.{" "}
          <Link href="/forgot-password" className="text-primary underline">
            Request a new one
          </Link>
          .
        </p>
      ) : (
        <form
          className="mt-8 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const newPassword = String(fd.get("password"));
            if (newPassword !== String(fd.get("confirm"))) return setError("Passwords don't match.");
            setBusy(true);
            const { error } = await authClient.resetPassword({ newPassword, token });
            setBusy(false);
            if (error) return setError(error.message ?? "This reset link is invalid or has expired.");
            router.replace("/login?reset=ok");
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="password">New password</Label>
            <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required className="h-11" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm">Confirm password</Label>
            <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required className="h-11" />
          </div>
          <FormError message={error} />
          <Button type="submit" className="h-11 w-full" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Update password
          </Button>
        </form>
      )}
    </div>
  );
}
