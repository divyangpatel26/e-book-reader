"use client";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3, Bookmark, BookOpen, ChevronsLeft, ChevronsRight, FolderHeart, Heart, Highlighter, Home, Library,
  LogOut, Menu, Settings, ShieldCheck, Target, UserRoundX, WifiOff,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { Logo, LogoMark } from "@/components/logo";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UploadButton, UploadDialog, UploadProcessingWatcher } from "@/components/upload/upload-dialog";
import { authClient } from "@/lib/auth-client";
import { claimLocalData, clearLocalData } from "@/lib/client/local-db";
import { flushOutbox } from "@/lib/client/outbox";
import { cn } from "@/lib/utils";
import { ThemeSync } from "./theme-sync";
import { UserProvider } from "./user-context";

const NAV = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/library", label: "My Library", icon: Library },
  { href: "/library?status=reading", label: "Continue Reading", icon: BookOpen },
  { href: "/collections", label: "Collections", icon: FolderHeart },
  { href: "/favorites", label: "Favorites", icon: Heart },
  { href: "/bookmarks", label: "Bookmarks", icon: Bookmark },
  { href: "/highlights", label: "Highlights & Notes", icon: Highlighter },
  { href: "/statistics", label: "Reading Statistics", icon: BarChart3 },
  { href: "/goals", label: "Reading Goals", icon: Target },
  { href: "/settings", label: "Settings", icon: Settings },
];

export interface ShellUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role?: string;
}

const ADMIN_NAV = { href: "/admin", label: "Admin", icon: ShieldCheck };

export function AppShell({ user, impersonatedBy, children }: { user: ShellUser; impersonatedBy?: string | null; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const online = useOnline();
  const pathname = usePathname();

  useEffect(() => {
    // Read the persisted preference after hydration (localStorage isn't available on the server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(localStorage.getItem("folio:sidebar-collapsed") === "1");
    void claimLocalData(user.id).then(() => flushOutbox(user.id));
  }, [user.id]);

  useEffect(() => {
    const onOnline = () => void flushOutbox(user.id);
    const onUnauthorized = () => (window.location.href = `/login?next=${encodeURIComponent(location.pathname)}`);
    const onMessage = (e: MessageEvent) => e.data?.type === "FLUSH_OUTBOX" && void flushOutbox(user.id);
    window.addEventListener("online", onOnline);
    window.addEventListener("folio:unauthorized", onUnauthorized);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("folio:unauthorized", onUnauthorized);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [user.id]);

  // Close the mobile drawer on navigation (state adjustment during render, no effect needed).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem("folio:sidebar-collapsed", c ? "0" : "1");
      return !c;
    });
  };

  return (
    <UserProvider user={user}>
    <div className="flex min-h-dvh">
      <ThemeSync />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex",
          collapsed ? "w-[68px]" : "w-64",
        )}
        aria-label="Main navigation"
      >
        <div className={cn("flex h-16 items-center", collapsed ? "justify-center" : "px-5")}>
          {collapsed ? (
            <Link href="/dashboard" aria-label="Folio home">
              <LogoMark />
            </Link>
          ) : (
            <Logo href="/dashboard" />
          )}
        </div>
        <div className={cn("px-3 pb-3", collapsed && "flex justify-center")}>
          <UploadButton onClick={() => setUploadOpen(true)} compact={collapsed} className={cn(!collapsed && "h-10 w-full")} />
        </div>
        <Suspense><SidebarNav collapsed={collapsed} isAdmin={user.role === "admin"} /></Suspense>
        <div className="mt-auto border-t p-3">
          <UserMenu user={user} collapsed={collapsed} />
          <Button variant="ghost" size="sm" onClick={toggle} className={cn("mt-2 w-full text-muted-foreground", collapsed ? "justify-center px-0" : "justify-start")} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <ChevronsRight /> : <><ChevronsLeft /> Collapse</>}
          </Button>
        </div>
      </aside>

      {/* Mobile header + drawer */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur md:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu />
          </Button>
          <Logo href="/dashboard" />
          <div className="ml-auto">
            <UploadButton onClick={() => setUploadOpen(true)} compact />
          </div>
        </header>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="w-72 bg-sidebar p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <div className="flex h-16 items-center px-5">
              <Logo href="/dashboard" />
            </div>
            <Suspense><SidebarNav collapsed={false} isAdmin={user.role === "admin"} /></Suspense>
            <div className="mt-auto border-t p-3">
              <UserMenu user={user} collapsed={false} />
            </div>
          </SheetContent>
        </Sheet>

        {impersonatedBy && <ImpersonationBanner user={user} />}
        {!online && (
          <div role="status" className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-1.5 text-sm text-amber-900 dark:text-amber-200">
            <WifiOff className="size-4" /> You&rsquo;re offline. Downloaded books still open, and changes sync when you reconnect.
          </div>
        )}

        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} />
      <UploadProcessingWatcher />
      <OpenUploadListener onOpen={() => setUploadOpen(true)} />
    </div>
    </UserProvider>
  );
}

function SidebarNav({ collapsed, isAdmin }: { collapsed: boolean; isAdmin: boolean }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-1">
      {(isAdmin ? [...NAV, ADMIN_NAV] : NAV).map((item) => {
        const [path, query] = item.href.split("?");
        const active = query ? pathname === path && search.includes(query) : pathname === path || (pathname.startsWith(path + "/") && path !== "/library") || (path === "/library" && pathname === "/library" && !search.includes("status=reading"));
        const link = (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-[0.92rem] transition-colors",
              active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
              collapsed && "justify-center px-0",
            )}
          >
            <item.icon className={cn("size-[18px] shrink-0", active && "text-primary")} aria-hidden />
            {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
          </Link>
        );
        return collapsed ? (
          <Tooltip key={item.href}>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right">{item.label}</TooltipContent>
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );
}

function UserMenu({ user, collapsed }: { user: ShellUser; collapsed: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className={cn("flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-sidebar-accent", collapsed && "justify-center")} aria-label="Account menu">
          <Avatar className="size-8">
            {user.image && <AvatarImage src={user.image} alt="" />}
            <AvatarFallback className="bg-primary/15 text-xs text-primary">{initials || "?"}</AvatarFallback>
          </Avatar>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{user.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-56">
        <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={async () => {
            await flushOutbox(user.id).catch(() => undefined);
            await authClient.signOut();
            await clearLocalData();
            qc.clear();
            router.replace("/login");
            router.refresh();
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ImpersonationBanner({ user }: { user: ShellUser }) {
  const [busy, setBusy] = useState(false);
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-3 bg-primary px-4 py-2 text-sm text-primary-foreground">
      <UserRoundX className="size-4" />
      <span>
        You are viewing Folio as <strong>{user.name}</strong> ({user.email}). Changes you make are made as this user.
      </span>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await authClient.admin.stopImpersonating();
          await clearLocalData();
          window.location.href = "/admin/users";
        }}
      >
        Stop impersonating
      </Button>
    </div>
  );
}

function OpenUploadListener({ onOpen }: { onOpen: () => void }) {
  useEffect(() => {
    const h = () => onOpen();
    window.addEventListener("folio:open-upload", h);
    return () => window.removeEventListener("folio:open-upload", h);
  }, [onOpen]);
  return null;
}

export function openUpload() {
  window.dispatchEvent(new CustomEvent("folio:open-upload"));
}

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}
