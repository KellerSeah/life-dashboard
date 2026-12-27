"use client";

import * as React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { createTask } from "@/lib/actions/planner";
import type { ISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useSave } from "./save-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { SEGMENTED } from "@/components/ui/misc";

/**
 * Global quick capture (Design 2.0). Only offered when the Tasks module is on,
 * and only creates tasks, the one record type it supports. A basic task is:
 * open (N, or the + menu), type, Enter. The title is focused on open; a failed
 * save keeps what was typed; a second Enter while saving is ignored, so one
 * task is created per submit. "More options" hands over to the full editor.
 */
/** Another record type that can be created (its own editor opens on its page). Only modules that are on. */
export type CaptureLink = { label: string; href: string; icon: LucideIcon };

export function QuickCapture({
  open,
  onOpenChange,
  today,
  links = [],
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  today: ISODate;
  links?: CaptureLink[];
}) {
  const save = useSave();
  const [title, setTitle] = React.useState("");
  const [plan, setPlan] = React.useState<"today" | "later">("today");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);
  const inFlight = React.useRef(false);

  React.useEffect(() => {
    if (open) setError(undefined);
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    if (!t) return setError("Enter a task name to continue.");
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const res = await save(() => createTask({ title: t, day: plan === "today" ? today : null }), {
      success: plan === "today" ? "Task added to today" : "Task added",
      refresh: true,
    });
    inFlight.current = false;
    setBusy(false);
    if (res.ok) {
      setTitle("");
      onOpenChange(false);
    } else setError(res.error);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Quick capture" description="Add a task now and organise it later.">
          <form onSubmit={submit} noValidate className="space-y-4">
            <Field label="Task" htmlFor="qc-title" error={error}>
              <Input
                id="qc-title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError(undefined);
                }}
                maxLength={200}
                autoFocus
                autoComplete="off"
                aria-invalid={!!error}
                placeholder="What needs doing?"
              />
            </Field>
            <div role="radiogroup" aria-label="Plan for" className={cn(SEGMENTED.list, "inline-grid grid-cols-2")}>
              {(["today", "later"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={plan === p}
                  onClick={() => setPlan(p)}
                  className={cn(SEGMENTED.item, "px-3", plan === p && SEGMENTED.active)}
                >
                  {p === "today" ? "For today" : "Not planned"}
                </button>
              ))}
            </div>
            {links.length > 0 && (
              <nav aria-label="Create something else" className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                <span className="mr-1 text-xs text-muted-foreground">Or create</span>
                {links.map((l) => (
                  <Link
                    key={l.href}
                    href={l.href}
                    onClick={() => onOpenChange(false)}
                    className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[13px] hover:bg-muted pointer-coarse:h-10 [&_svg]:size-3.5"
                  >
                    <l.icon /> {l.label}
                  </Link>
                ))}
              </nav>
            )}
            <DialogFooter className="sm:justify-between">
              <Button asChild variant="link" size="sm" className="self-start sm:self-auto">
                <Link href="/tasks?new=1" onClick={() => onOpenChange(false)}>
                  More options
                </Link>
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Add task
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

/** True when a key press belongs to a text field or editable region (so single-key shortcuts stay out of the way). */
export function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!el.closest("[role=dialog],[role=combobox],[role=menu],[role=listbox]");
}
