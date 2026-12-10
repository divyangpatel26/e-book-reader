"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Flame, Plus, Target, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/client/api";
import { keys, useGoals, type Goal } from "@/lib/client/hooks";
import { cn } from "@/lib/utils";

const TYPES: Record<Goal["goalType"], { label: (n: number) => string; unit: string; defaultTarget: number }> = {
  DAILY_MINUTES: { label: (n) => `Read for ${n} minutes every day`, unit: "minutes", defaultTarget: 30 },
  DAILY_PAGES: { label: (n) => `Read ${n} pages per day`, unit: "pages", defaultTarget: 20 },
  MONTHLY_BOOKS: { label: (n) => `Complete ${n} book${n === 1 ? "" : "s"} per month`, unit: "books", defaultTarget: 2 },
  YEARLY_BOOKS: { label: (n) => `Read ${n} books this year`, unit: "books", defaultTarget: 24 },
};

function Ring({ pct, achieved }: { pct: number; achieved: boolean }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 80 80" className="size-20 -rotate-90" aria-hidden>
      <circle cx="40" cy="40" r={r} fill="none" stroke="var(--muted)" strokeWidth="7" />
      <circle cx="40" cy="40" r={r} fill="none" stroke={achieved ? "oklch(0.6 0.15 150)" : "var(--primary)"} strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} className="transition-[stroke-dashoffset] duration-700" />
    </svg>
  );
}

export function GoalsView() {
  const { data, isLoading } = useGoals();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<Goal["goalType"]>("DAILY_MINUTES");
  const [target, setTarget] = useState(30);
  const refresh = () => void qc.invalidateQueries({ queryKey: keys.goals });
  const create = useMutation({
    mutationFn: () => api("/api/goals", { method: "POST", json: { goalType: type, targetValue: target } }),
    onSuccess: () => {
      refresh();
      setOpen(false);
      toast.success("Goal created");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`/api/goals/${id}`, { method: "DELETE" }), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e)) });

  return (
    <div>
      <div className="mb-6 flex justify-end">
        <Button onClick={() => setOpen(true)}>
          <Plus /> New goal
        </Button>
      </div>
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-2xl" />)}</div>
      ) : !data?.length ? (
        <EmptyState icon={Target} title="Set a reading goal" body="Small, steady goals build a habit: 30 minutes a day, 20 pages a day, or 24 books a year." action={<Button onClick={() => setOpen(true)}>Create a goal</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((g) => {
            const t = TYPES[g.goalType];
            return (
              <article key={g.id} className="group rounded-2xl border bg-card p-5">
                <div className="flex items-center gap-5">
                  <div className="relative">
                    <Ring pct={g.percentage} achieved={g.achieved} />
                    <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">{g.percentage}%</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-serif text-xl leading-snug font-medium">{t.label(g.targetValue)}</h2>
                    <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                      {g.current} / {g.targetValue} {t.unit} {g.period}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3 text-sm">
                      {g.achieved && (
                        <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400">
                          <CheckCircle2 className="size-4" /> Achieved
                        </span>
                      )}
                      {g.streak !== null && (
                        <span className="inline-flex items-center gap-1 text-muted-foreground">
                          <Flame className="size-4 text-orange-500" /> {g.streak}-day streak
                        </span>
                      )}
                    </div>
                  </div>
                  <Button variant="ghost" size="icon-sm" className="self-start opacity-50 group-hover:opacity-100" onClick={() => remove.mutate(g.id)} aria-label="Delete goal">
                    <Trash2 />
                  </Button>
                </div>
                {g.history.length > 0 && (
                  <div className="mt-4 flex gap-1" aria-label="Last 14 days">
                    {g.history.map((h) => (
                      <div key={h.date} title={`${h.date}: ${h.met ? "goal met" : "not met"}`} className={cn("h-2 flex-1 rounded-full", h.met ? "bg-primary" : "bg-muted")} />
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New reading goal</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Goal type</Label>
              <Select
                value={type}
                onValueChange={(v) => {
                  setType(v as Goal["goalType"]);
                  setTarget(TYPES[v as Goal["goalType"]].defaultTarget);
                }}
              >
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="DAILY_MINUTES">Minutes per day</SelectItem>
                  <SelectItem value="DAILY_PAGES">Pages per day</SelectItem>
                  <SelectItem value="MONTHLY_BOOKS">Books per month</SelectItem>
                  <SelectItem value="YEARLY_BOOKS">Books per year</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="g-target">Target ({TYPES[type].unit})</Label>
              <Input id="g-target" type="number" min={1} max={100000} value={target} onChange={(e) => setTarget(Number(e.target.value))} />
            </div>
            <p className="rounded-lg bg-muted p-3 text-sm">{TYPES[type].label(target || 0)}</p>
          </div>
          <DialogFooter>
            <Button onClick={() => create.mutate()} disabled={!target || create.isPending}>
              Create goal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
