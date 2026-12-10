import { ArrowRight, BookOpenText, CloudCog, Highlighter, LineChart, Smartphone, WifiOff } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { getServerSession } from "@/lib/server/session";
import { getRegistrationMode } from "@/lib/server/settings";

const features = [
  { icon: BookOpenText, title: "A real reading room", body: "Single, double-page, scrolling and page-turn modes with themes from warm paper to high contrast — your PDF, faithfully rendered." },
  { icon: CloudCog, title: "Never lose your place", body: "Your exact position — page and spot on the page — is saved as you read and follows you to every device." },
  { icon: Highlighter, title: "Mark what matters", body: "Highlights in six colours, notes, bookmarks, and exports to Markdown, text or PDF." },
  { icon: LineChart, title: "Honest statistics", body: "Active reading time that pauses when you do, streaks, goals and a year-long activity map." },
  { icon: WifiOff, title: "Works offline", body: "Download books for the train. Progress and notes sync the moment you're back online." },
  { icon: Smartphone, title: "Install anywhere", body: "A progressive web app for desktop, tablet and phone — no app store needed." },
];

export default async function Landing() {
  const [session, mode] = await Promise.all([getServerSession(), getRegistrationMode()]);
  const signupsOpen = mode !== "CLOSED";
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          {session ? (
            <Button asChild>
              <Link href="/dashboard">
                Open library <ArrowRight />
              </Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost">
                <Link href="/login">Sign in</Link>
              </Button>
              {signupsOpen && (
                <Button asChild>
                  <Link href="/register">Create account</Link>
                </Button>
              )}
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-14 px-6 pt-10 pb-24 md:grid-cols-[1.1fr_1fr] md:pt-20">
          <div>
            <p className="mb-5 text-sm font-medium tracking-[0.18em] text-primary uppercase">Your personal reading room</p>
            <h1 className="font-serif text-5xl leading-[1.05] font-medium tracking-tight text-balance md:text-7xl">
              Every book, exactly where you left it.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground text-pretty">
              Upload your PDFs and Folio turns them into a calm, beautiful library. Close the tab mid-sentence; open it tomorrow on your phone — you&rsquo;re
              back on the same line.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button asChild size="lg" className="h-12 px-6 text-base">
                <Link href={session ? "/dashboard" : signupsOpen ? "/register" : "/login"}>
                  Start reading <ArrowRight />
                </Link>
              </Button>
              {!session && (
                <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
                  <Link href="/login">I have an account</Link>
                </Button>
              )}
            </div>
          </div>

          <div aria-hidden className="relative mx-auto h-[420px] w-full max-w-md">
            <div className="absolute inset-x-6 bottom-0 h-6 rounded-[50%] bg-foreground/10 blur-xl" />
            {[
              { bg: "#2b3a4a", accent: "#e9b949", rot: "-rotate-6", x: "left-0", t: "The Keeper's Ledger" },
              { bg: "#7a2e22", accent: "#f6efe4", rot: "rotate-3", x: "left-1/4", t: "Field Notes" },
              { bg: "#3f5b45", accent: "#f2d7a6", rot: "-rotate-1", x: "left-1/2", t: "Data Systems" },
            ].map((b, i) => (
              <div
                key={i}
                className={`absolute bottom-6 ${b.x} ${b.rot} flex h-72 w-48 flex-col justify-between rounded-r-xl rounded-l-sm p-5 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.45)] transition-transform duration-500 hover:-translate-y-3`}
                style={{ background: b.bg, color: b.accent }}
              >
                <div className="h-px w-10" style={{ background: b.accent }} />
                <div>
                  <div className="font-serif text-2xl leading-tight">{b.t}</div>
                  <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/15">
                    <div className="h-full rounded-full" style={{ width: `${[35, 72, 12][i]}%`, background: b.accent }} />
                  </div>
                  <div className="mt-1.5 text-[11px] opacity-80">{["p. 124 of 350", "p. 88 of 122", "p. 31 of 260"][i]}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="border-t bg-card/60">
          <div className="mx-auto grid max-w-6xl gap-x-10 gap-y-12 px-6 py-20 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title}>
                <f.icon className="mb-4 size-6 text-primary" aria-hidden />
                <h2 className="font-serif text-xl font-medium">{f.title}</h2>
                <p className="mt-2 leading-relaxed text-muted-foreground">{f.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-10 text-sm text-muted-foreground">
        <span>© {new Date().getFullYear()} Folio. Read what you own.</span>
        <span>Your books stay private to your account.</span>
      </footer>
    </div>
  );
}
