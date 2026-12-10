import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" aria-hidden className={cn("size-7 shrink-0", className)}>
      <rect width="512" height="512" rx="112" fill="#7a2e22" />
      <path d="M256 150c-40-26-92-34-140-28v228c48-6 100 2 140 28 40-26 92-34 140-28V122c-48-6-100 2-140 28z" fill="#f6efe4" />
      <path d="M256 150v228" stroke="#7a2e22" strokeWidth="10" />
      <path d="M318 122v92l22-16 22 16v-96" fill="#e9b949" />
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5 rounded-md", className)} aria-label="Folio home">
      <LogoMark />
      <span className="font-serif text-[1.45rem] font-medium tracking-tight">Folio</span>
    </Link>
  );
}
