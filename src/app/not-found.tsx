import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 text-center">
      <p className="font-display text-6xl font-medium text-muted-foreground/50">404</p>
      <h1 className="mt-4 font-display text-2xl font-medium">This page doesn&apos;t exist</h1>
      <p className="mt-2 text-sm text-muted-foreground">It may not have been built yet, or the link is wrong.</p>
      <Button asChild className="mt-6">
        <Link href="/">Back to overview</Link>
      </Button>
    </div>
  );
}
