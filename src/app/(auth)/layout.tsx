import { Logo } from "@/components/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Logo />
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">{children}</main>
      </div>
      <aside aria-hidden className="relative hidden overflow-hidden bg-[#2b2320] lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_20%,#7a2e22_0%,transparent_55%),radial-gradient(ellipse_at_80%_90%,#3f5b45_0%,transparent_50%)] opacity-80" />
        <div className="relative flex h-full flex-col justify-end p-14 text-[#f6efe4]">
          <blockquote className="font-serif text-4xl leading-snug font-light text-balance">
            “The words wait in the dark until a reader arrives — and then, for a while, two minds share the same small room.”
          </blockquote>
          <p className="mt-6 text-sm tracking-wide text-[#f6efe4]/70">— The Keeper&rsquo;s Ledger, Folio sample book</p>
        </div>
      </aside>
    </div>
  );
}
