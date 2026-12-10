"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudOff, HardDrive, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ReaderSettings } from "@/components/reader/reader-settings";
import { useUser } from "@/components/shell/user-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { authClient } from "@/lib/auth-client";
import { api, errorMessage } from "@/lib/client/api";
import { formatBytes, keys, usePreferences, useUpdatePreferences } from "@/lib/client/hooks";
import { clearLocalData, listOfflineBooks, removeOfflineBook } from "@/lib/client/local-db";
import type { ReadingMode } from "@/lib/progress/core";

interface Me {
  id: string;
  name: string;
  email: string;
  image: string | null;
  createdAt: string;
  providers: string[];
  googleEnabled: boolean;
  storageBytes: number;
  bookCount: number;
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-6 border-b py-10 first:pt-0 md:grid-cols-[260px_1fr]">
      <div>
        <h2 className="font-serif text-xl font-medium">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}

export function SettingsView() {
  const user = useUser();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useQuery({ queryKey: keys.me, queryFn: () => api<Me>("/api/me") });
  const { data: prefs } = usePreferences();
  const update = useUpdatePreferences();
  const [offline, setOffline] = useState<{ bookId: string; title: string; size: number; savedAt: number }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    void listOfflineBooks(user.id).then(setOffline);
  }, [user.id]);

  return (
    <div>
      <Section title="Profile" description="How you appear in Folio.">
        {me ? (
          <form
            className="max-w-md space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get("name")).trim();
              setBusy("profile");
              const { error } = await authClient.updateUser({ name });
              setBusy(null);
              if (error) return toast.error(error.message ?? "Could not update profile");
              toast.success("Profile updated");
              void qc.invalidateQueries({ queryKey: keys.me });
              router.refresh();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" defaultValue={me.name} required maxLength={80} />
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input value={me.email} disabled />
            </div>
            <p className="text-sm text-muted-foreground">
              Sign-in methods: {me.providers.map((p) => (p === "credential" ? "Email & password" : p === "google" ? "Google" : p)).join(", ")} · Member since {new Date(me.createdAt).toLocaleDateString()}
            </p>
            <Button type="submit" disabled={busy === "profile"}>
              {busy === "profile" && <Loader2 className="animate-spin" />} Save profile
            </Button>
          </form>
        ) : (
          <Skeleton className="h-40 max-w-md" />
        )}
      </Section>

      {me?.providers.includes("credential") && (
        <Section title="Password" description="Changing your password signs out your other devices.">
          <form
            className="max-w-md space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fd = new FormData(form);
              setBusy("pw");
              const { error } = await authClient.changePassword({
                currentPassword: String(fd.get("current")),
                newPassword: String(fd.get("next")),
                revokeOtherSessions: true,
              });
              setBusy(null);
              if (error) return toast.error(error.message ?? "Could not change password");
              form.reset();
              toast.success("Password changed");
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="current">Current password</Label>
              <Input id="current" name="current" type="password" autoComplete="current-password" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="next">New password</Label>
              <Input id="next" name="next" type="password" autoComplete="new-password" minLength={8} required />
            </div>
            <Button type="submit" variant="outline" disabled={busy === "pw"}>
              Change password
            </Button>
          </form>
        </Section>
      )}

      <Section title="Reading preferences" description="Synced to every device you sign in on. Page settings apply to the original PDF; text settings apply to reflow mode.">
        {prefs ? (
          <div className="max-w-md overflow-hidden rounded-2xl border bg-card">
            <ReaderSettings
              prefs={prefs}
              update={(p) => update.mutate(p)}
              mode={prefs.defaultReadingMode as ReadingMode}
              setMode={(m) => update.mutate({ defaultReadingMode: m })}
              hasText
            />
          </div>
        ) : (
          <Skeleton className="h-96 max-w-md" />
        )}
      </Section>

      <Section title="Offline books" description="Books downloaded to this device for reading without a connection.">
        {offline === null ? (
          <Skeleton className="h-20 max-w-md" />
        ) : offline.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CloudOff className="size-4" /> No books downloaded. Use “Download for offline” from a book&rsquo;s menu.
          </p>
        ) : (
          <ul className="max-w-xl divide-y rounded-xl border bg-card">
            {offline.map((b) => (
              <li key={b.bookId} className="flex items-center gap-3 px-4 py-3">
                <HardDrive className="size-4 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{b.title}</span>
                <span className="text-xs text-muted-foreground">{formatBytes(b.size)}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove offline copy of ${b.title}`}
                  onClick={async () => {
                    await removeOfflineBook(user.id, b.bookId);
                    setOffline((l) => l?.filter((x) => x.bookId !== b.bookId) ?? null);
                    toast.success("Offline copy removed");
                  }}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Button
          variant="outline"
          className="mt-4"
          onClick={async () => {
            await clearLocalData();
            setOffline([]);
            toast.success("Local data on this device cleared");
          }}
        >
          Clear all local data on this device
        </Button>
      </Section>

      <Section title="Storage" description="Your uploaded originals.">
        <p className="text-sm">
          {me ? `${me.bookCount} book${me.bookCount === 1 ? "" : "s"} · ${formatBytes(me.storageBytes)}` : "…"}
        </p>
      </Section>

      <Section title="Delete account" description="Permanently deletes your account, every book, note, highlight and statistic.">
        <Button
          variant="outline"
          className="border-destructive/40 text-destructive hover:bg-destructive/10"
          onClick={async () => {
            if (!confirm("Delete your account and all of your books permanently? This cannot be undone.")) return;
            const password = me?.providers.includes("credential") ? prompt("Enter your password to confirm") ?? undefined : undefined;
            const { error } = await authClient.deleteUser({ password });
            if (error) return toast.error(error.message ?? errorMessage(error));
            await clearLocalData();
            window.location.href = "/";
          }}
        >
          Delete my account
        </Button>
      </Section>
    </div>
  );
}
