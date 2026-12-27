"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, CloudOff, Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/utils";
import { cn } from "@/lib/utils";

type Status = "idle" | "saving" | "saved" | "error";

type SaveOptions = {
  /** Toast shown on success. */
  success?: string;
  /**
   * Re-fetch the page after a successful save. Needed when the change affects
   * the layout itself (sidebar, appearance): the render that follows a server
   * action can reuse the session user read before the change.
   */
  refresh?: boolean;
};

const SaveContext = React.createContext<{
  status: Status;
  save: <T>(fn: () => Promise<ActionResult<T>>, opts?: SaveOptions) => Promise<ActionResult<T>>;
} | null>(null);

/**
 * Central save tracker. Every mutation goes through `save()`, which drives the
 * "Saving… / Saved" indicator in the top bar and surfaces errors as toasts.
 */
export function SaveProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = React.useState(0);
  const [status, setStatus] = React.useState<Status>("idle");
  const router = useRouter();
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = React.useCallback(
    async <T,>(fn: () => Promise<ActionResult<T>>, opts?: SaveOptions) => {
      setPending((n) => n + 1);
      setStatus("saving");
      clearTimeout(timer.current);
      let result: ActionResult<T>;
      try {
        result = await fn();
      } catch {
        result = {
          ok: false,
          error: navigator.onLine
            ? "Couldn't reach the server. Your change was not saved."
            : "You're offline. Your change was not saved.",
        };
      }
      setPending((n) => n - 1);
      if (result.ok) {
        setStatus("saved");
        if (opts?.success) toast.success(opts.success);
        if (opts?.refresh) router.refresh();
        timer.current = setTimeout(() => setStatus("idle"), 2500);
      } else {
        setStatus("error");
        toast.error(result.error);
        if (result.error.includes("sign in")) router.push("/login");
        else router.refresh(); // resync any optimistic UI with the server
      }
      return result;
    },
    [router],
  );

  const effective: Status = pending > 0 ? "saving" : status;
  return <SaveContext.Provider value={{ status: effective, save }}>{children}</SaveContext.Provider>;
}

export function useSave() {
  const ctx = React.useContext(SaveContext);
  if (!ctx) throw new Error("useSave must be used inside SaveProvider");
  return ctx.save;
}

export function SaveIndicator({ className }: { className?: string }) {
  const ctx = React.useContext(SaveContext);
  const [online, setOnline] = React.useState(true);

  React.useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  const status = ctx?.status ?? "idle";
  let content: React.ReactNode = null;
  if (!online) {
    content = (
      <span className="flex items-center gap-1.5 text-warning">
        <CloudOff className="size-3.5" /> Offline — changes won&apos;t save
      </span>
    );
  } else if (status === "saving") {
    content = (
      <span className="flex items-center gap-1.5">
        <Loader2 className="size-3.5 animate-spin" /> Saving…
      </span>
    );
  } else if (status === "saved") {
    content = (
      <span className="flex items-center gap-1.5 text-success">
        <Check className="size-3.5" /> Saved
      </span>
    );
  } else if (status === "error") {
    content = <span className="text-destructive">Not saved</span>;
  }

  return (
    <div aria-live="polite" className={cn("min-w-0 text-xs text-muted-foreground animate-fade-in", className)}>
      {content}
    </div>
  );
}
