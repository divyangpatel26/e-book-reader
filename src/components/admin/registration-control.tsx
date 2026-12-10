"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DoorClosed, DoorOpen, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/client/api";
import { relativeTime } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";

type Mode = "OPEN" | "APPROVAL" | "CLOSED";
interface Settings {
  registrationMode: Mode;
  updatedAt: string;
  updatedBy: string | null;
  pendingApprovals: number;
}

const OPTIONS: { mode: Mode; title: string; body: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { mode: "OPEN", title: "Open", body: "Anyone can create an account and start reading right away.", icon: DoorOpen },
  { mode: "APPROVAL", title: "Approval required", body: "Anyone can sign up, but can't sign in until you approve the account.", icon: UserRoundCheck },
  { mode: "CLOSED", title: "Closed", body: "No new accounts (email or Google). Existing users are unaffected.", icon: DoorClosed },
];

/** Admin control for who may create an account. */
export function RegistrationControl({ onShowPending }: { onShowPending?: () => void }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api<Settings>("/api/admin/settings") });
  const save = useMutation({
    mutationFn: (registrationMode: Mode) => api<Settings>("/api/admin/settings", { method: "PATCH", json: { registrationMode } }),
    onSuccess: (s) => {
      toast.success(`Sign-ups are now ${OPTIONS.find((o) => o.mode === s.registrationMode)!.title.toLowerCase()}`);
      void qc.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const current = save.isPending ? save.variables : data?.registrationMode;

  return (
    <section className="mb-8 rounded-2xl border bg-card p-5" aria-labelledby="registration-heading">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="registration-heading" className="font-serif text-xl font-medium">
            Sign-ups
          </h2>
          <p className="text-sm text-muted-foreground">Choose who can create a new account.</p>
        </div>
        {data && (
          <p className="text-xs text-muted-foreground">
            Last changed {relativeTime(data.updatedAt)}
            {data.updatedBy ? ` by ${data.updatedBy}` : ""}
          </p>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Registration mode">
        {OPTIONS.map((o) => {
          const active = current === o.mode;
          return (
            <button
              key={o.mode}
              role="radio"
              aria-checked={active}
              disabled={!data || save.isPending}
              onClick={() => !active && save.mutate(o.mode)}
              data-testid={`registration-${o.mode}`}
              className={cn(
                "flex gap-3 rounded-xl border p-4 text-left transition-colors disabled:opacity-60",
                active ? "border-primary bg-primary/6 ring-1 ring-primary" : "hover:bg-accent/40",
              )}
            >
              <o.icon className={cn("mt-0.5 size-5 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
              <span>
                <span className="block font-medium">{o.title}</span>
                <span className="block text-sm text-muted-foreground">{o.body}</span>
              </span>
            </button>
          );
        })}
      </div>
      {data && data.pendingApprovals > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-500/12 px-4 py-3 text-sm" role="status">
          <span>
            <strong>{data.pendingApprovals}</strong> account{data.pendingApprovals === 1 ? " is" : "s are"} waiting for approval.
          </span>
          {onShowPending && (
            <button onClick={onShowPending} className="font-medium text-primary underline-offset-4 hover:underline">
              Review
            </button>
          )}
        </div>
      )}
    </section>
  );
}
