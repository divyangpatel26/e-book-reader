"use client";
import { Columns2, File, Rows3, GalleryHorizontal, Type } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { Preferences } from "@/lib/preferences";
import type { ReadingMode } from "@/lib/progress/core";
import { cn } from "@/lib/utils";

const THEMES: { id: Preferences["theme"]; label: string; bg: string; fg: string }[] = [
  { id: "light", label: "Light", bg: "#fbf9f6", fg: "#2a2420" },
  { id: "dark", label: "Dark", bg: "#1c1917", fg: "#ece7e1" },
  { id: "sepia", label: "Sepia", bg: "#f1e5cc", fg: "#5b4632" },
  { id: "paper", label: "Warm paper", bg: "#f7efdf", fg: "#3a3128" },
  { id: "contrast", label: "High contrast", bg: "#000000", fg: "#ffffff" },
  { id: "system", label: "System", bg: "linear-gradient(135deg,#fbf9f6 50%,#1c1917 50%)", fg: "#888" },
];

export const MODES: { id: ReadingMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "continuous", label: "Scroll", icon: Rows3 },
  { id: "single", label: "Single", icon: File },
  { id: "double", label: "Two-page", icon: Columns2 },
  { id: "horizontal", label: "Page turn", icon: GalleryHorizontal },
  { id: "reflow", label: "Text", icon: Type },
];

function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <Label className="text-sm">{label}</Label>
        {hint && <span className="text-xs text-muted-foreground tabular-nums">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function ReaderSettings({ prefs, update, mode, setMode, hasText }: { prefs: Preferences; update: (p: Partial<Preferences>) => void; mode: ReadingMode; setMode: (m: ReadingMode) => void; hasText: boolean }) {
  return (
    <div className="space-y-6 p-5">
      <section className="space-y-3">
        <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Theme</h3>
        <div className="grid grid-cols-3 gap-2">
          {THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => update({ theme: t.id })}
              aria-pressed={prefs.theme === t.id}
              className={cn("flex flex-col items-center gap-1.5 rounded-lg border p-2 text-xs", prefs.theme === t.id && "border-primary ring-1 ring-primary")}
            >
              <span className="flex h-8 w-full items-center justify-center rounded font-serif text-base" style={{ background: t.bg, color: t.fg }}>
                Aa
              </span>
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Reading mode</h3>
        <div className="grid grid-cols-5 gap-1.5">
          {MODES.map((m) => (
            <button
              key={m.id}
              disabled={m.id === "reflow" && !hasText}
              onClick={() => setMode(m.id)}
              aria-pressed={mode === m.id}
              title={m.id === "reflow" && !hasText ? "No extractable text in this PDF" : undefined}
              className={cn("flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-[11px] disabled:opacity-40", mode === m.id && "border-primary bg-primary/8 text-primary")}
            >
              <m.icon className="size-4" />
              {m.label}
            </button>
          ))}
        </div>
      </section>

      {mode !== "reflow" ? (
        <section className="space-y-5">
          <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Page layout (original PDF)</h3>
          <Row label="Brightness" hint={`${Math.round(prefs.brightness * 100)}%`}>
            <Slider min={40} max={100} step={5} value={[prefs.brightness * 100]} onValueChange={([v]) => update({ brightness: v / 100 })} aria-label="Brightness" />
          </Row>
          <Row label="Page spacing" hint={`${prefs.pageSpacing}px`}>
            <Slider min={0} max={64} step={4} value={[prefs.pageSpacing]} onValueChange={([v]) => update({ pageSpacing: v })} aria-label="Page spacing" />
          </Row>
          <Row label="Maximum reader width" hint={`${prefs.readerWidth}px`}>
            <Slider min={480} max={2400} step={40} value={[prefs.readerWidth]} onValueChange={([v]) => update({ readerWidth: v })} aria-label="Reader width" />
          </Row>
          <Row label="Page colours">
            <Select value={prefs.pageBackground} onValueChange={(v) => update({ pageBackground: v as Preferences["pageBackground"] })}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="theme">Match theme (tint pages)</SelectItem>
                <SelectItem value="original">Original colours</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row label="Page transition">
            <Select value={prefs.pageTransition} onValueChange={(v) => update({ pageTransition: v as Preferences["pageTransition"] })}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="slide">Slide</SelectItem>
                <SelectItem value="curl">Page turn</SelectItem>
                <SelectItem value="fade">Fade</SelectItem>
                <SelectItem value="none">None</SelectItem>
              </SelectContent>
            </Select>
          </Row>
        </section>
      ) : (
        <section className="space-y-5">
          <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Text (reflow mode)</h3>
          <Row label="Font">
            <Select value={prefs.fontFamily} onValueChange={(v) => update({ fontFamily: v as Preferences["fontFamily"] })}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="serif">Serif</SelectItem>
                <SelectItem value="sans">Sans-serif</SelectItem>
                <SelectItem value="dyslexic">Readable (wide spacing)</SelectItem>
                <SelectItem value="mono">Monospace</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row label="Font size" hint={`${prefs.fontSize}px`}>
            <Slider min={12} max={40} step={1} value={[prefs.fontSize]} onValueChange={([v]) => update({ fontSize: v })} aria-label="Font size" />
          </Row>
          <Row label="Line height" hint={prefs.lineHeight.toFixed(2)}>
            <Slider min={100} max={250} step={5} value={[prefs.lineHeight * 100]} onValueChange={([v]) => update({ lineHeight: v / 100 })} aria-label="Line height" />
          </Row>
          <Row label="Paragraph spacing" hint={`${prefs.paragraphSpacing.toFixed(1)}em`}>
            <Slider min={0} max={30} step={1} value={[prefs.paragraphSpacing * 10]} onValueChange={([v]) => update({ paragraphSpacing: v / 10 })} aria-label="Paragraph spacing" />
          </Row>
          <Row label="Margins" hint={`${prefs.margins}px`}>
            <Slider min={0} max={160} step={8} value={[prefs.margins]} onValueChange={([v]) => update({ margins: v })} aria-label="Margins" />
          </Row>
          <Row label="Alignment">
            <Select value={prefs.textAlign} onValueChange={(v) => update({ textAlign: v as Preferences["textAlign"] })}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="left">Left</SelectItem>
                <SelectItem value="justify">Justified</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
            Text mode re-flows the extracted text. Complex layouts, tables, equations and scanned pages are best read in the original page modes.
          </p>
        </section>
      )}

      <section className="space-y-4">
        <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Behaviour</h3>
        <label className="flex items-center justify-between gap-3 text-sm">
          Auto-hide toolbars while reading
          <Switch checked={prefs.toolbarAutoHide} onCheckedChange={(v) => update({ toolbarAutoHide: v })} />
        </label>
        <Row label="Pause reading timer after idle" hint={`${Math.round(prefs.idleTimeoutSeconds / 60)} min`}>
          <Slider min={1} max={30} step={1} value={[Math.round(prefs.idleTimeoutSeconds / 60)]} onValueChange={([v]) => update({ idleTimeoutSeconds: v * 60 })} aria-label="Idle timeout" />
        </Row>
      </section>
    </div>
  );
}
