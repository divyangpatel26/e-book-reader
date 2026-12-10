import Link from "next/link";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6 text-center">
      <Logo />
      <p className="font-serif text-7xl text-primary">404</p>
      <div>
        <h1 className="font-serif text-2xl font-medium">This page isn&rsquo;t in the library</h1>
        <p className="mt-2 text-muted-foreground">It may have been moved, deleted, or never existed — or it belongs to another account.</p>
      </div>
      <Button asChild>
        <Link href="/dashboard">Back to your books</Link>
      </Button>
    </div>
  );
}
