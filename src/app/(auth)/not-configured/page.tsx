import type { Metadata } from "next";
import { ShieldAlert } from "lucide-react";
import { BrandLogo } from "@/components/layout/brand";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Setup required" };

/** Shown (and nothing else is reachable) until the server is configured. Reveals no configuration values. */
export default function NotConfiguredPage() {
  return (
    <>
      <BrandLogo className="mx-auto mb-7 flex h-6 w-fit" />
      <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-lift">
        <span className="mx-auto mb-4 flex size-11 items-center justify-center rounded-full bg-warning-soft text-warning">
          <ShieldAlert className="size-5" />
        </span>
        <h1 className="font-display text-2xl font-medium">Setup required</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          This workspace isn&apos;t connected to its secure backend yet, so it&apos;s locked. Follow{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">docs/SUPABASE_SETUP.md</code> in the project to finish
          setup, then restart the server.
        </p>
      </div>
    </>
  );
}
