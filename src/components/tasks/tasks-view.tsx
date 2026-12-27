"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Inbox, Plus, Search, Sun, SunDim, X } from "lucide-react";
import type { Task, TaskCategory } from "@/lib/db/schema";
import type { TaskView } from "@/lib/queries";
import { createTask, setTaskPlan } from "@/lib/actions/planner";
import { formatDayMonth, relativeDayLabel, type ISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { PAGE_TABS, PANEL_PAD, PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form";
import { DropdownMenuItem, EmptyState } from "@/components/ui/misc";
import { TaskDialog, type TaskDialogState } from "@/components/planner/task-dialog";
import { QuickAdd, sortTasks, TaskItem, useTaskActions, type SortMode } from "@/components/planner/task-parts";

const VIEWS: { id: TaskView; label: string; href: string }[] = [
  { id: "today", label: "Today", href: "/tasks" },
  { id: "upcoming", label: "Upcoming", href: "/tasks/upcoming" },
  { id: "overdue", label: "Overdue", href: "/tasks/overdue" },
  { id: "unplanned", label: "Unplanned", href: "/tasks/unplanned" },
  { id: "all", label: "All open", href: "/tasks/all" },
  { id: "done", label: "Completed", href: "/tasks/done" },
];

const EMPTY: Record<TaskView, { title: string; description: string }> = {
  today: { title: "Nothing for today", description: "Tasks you plan for today or that are due today show up here." },
  upcoming: { title: "Nothing upcoming", description: "Tasks planned or due after today show up here." },
  overdue: { title: "Nothing overdue", description: "Open tasks past their due date show up here." },
  unplanned: { title: "No unplanned tasks", description: "Tasks without a plan date or due date show up here." },
  all: { title: "No open tasks", description: "Add a task to get started." },
  done: { title: "No completed tasks yet", description: "Tasks you complete show up here." },
};

export function TasksView({
  view,
  today,
  openNew,
  openId,
  tasks: initial,
  categories,
  counts,
}: {
  view: TaskView;
  today: ISODate;
  openNew: boolean;
  openId: string | null;
  tasks: Task[];
  categories: TaskCategory[];
  counts: { today: number; overdue: number; open: number };
}) {
  const save = useSave();
  const [tasks, setTasks] = React.useState(initial);
  React.useEffect(() => setTasks(initial), [initial]);
  const actions = useTaskActions(setTasks);
  const [dialog, setDialog] = React.useState<TaskDialogState>(null);
  const [q, setQ] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [sort, setSort] = React.useState<SortMode | "due">(view === "done" ? "manual" : "due");
  const catById = React.useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  // Deep links: /tasks?new=1 (from the + menu) and ?open=<id> (from search).
  React.useEffect(() => {
    if (openNew) setDialog({ mode: "create", day: view === "today" ? today : null });
    else if (openId) {
      const t = initial.find((x) => x.id === openId);
      if (t) setDialog({ mode: "edit", task: t });
    }
    if (openNew || openId) window.history.replaceState(null, "", window.location.pathname);
    // Only on first render of this view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = React.useMemo(() => {
    const term = q.trim().toLowerCase();
    let list = tasks.filter(
      (t) =>
        (!term || t.title.toLowerCase().includes(term) || t.notes?.toLowerCase().includes(term)) &&
        (!category || (category === "none" ? !t.categoryId : t.categoryId === category)),
    );
    if (view !== "done") {
      list =
        sort === "due"
          ? [...list].sort((a, b) => (a.deadline ?? a.day ?? "9999").localeCompare(b.deadline ?? b.day ?? "9999") || (a.dueTime ?? "").localeCompare(b.dueTime ?? ""))
          : sortTasks(list, sort as SortMode);
    }
    return list;
  }, [tasks, q, category, sort, view]);

  // Group by date in Upcoming; otherwise one list.
  const groups = React.useMemo(() => {
    if (view !== "upcoming") return [{ key: "all", label: null as string | null, items: filtered }];
    const map = new Map<string, Task[]>();
    for (const t of filtered) {
      const d = [t.day, t.deadline].filter((x): x is string => !!x && x > today).sort()[0] ?? "later";
      map.set(d, [...(map.get(d) ?? []), t]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, items]) => ({
      key: d,
      label: d === "later" ? "Later" : `${relativeDayLabel(d, today)}${relativeDayLabel(d, today).startsWith("In") ? ` · ${formatDayMonth(d)}` : ""}`,
      items,
    }));
  }, [filtered, view, today]);

  const quickAdd = async (title: string) => {
    const res = await save(() => createTask({ title, day: view === "today" ? today : null }));
    if (res.ok && (view === "today" || view === "all" || view === "unplanned")) setTasks((l) => [...l, res.data]);
    return res.ok;
  };

  const plan = async (t: Task, day: string | null) => {
    setTasks((list) =>
      view === "today" && day === null && t.deadline !== today ? list.filter((x) => x.id !== t.id) : list.map((x) => (x.id === t.id ? { ...x, day } : x)),
    );
    await save(() => setTaskPlan(t.id, day), { success: day ? "Added to My Day" : "Removed from My Day" });
  };

  const filtering = !!q || !!category;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Productivity"
        title="Tasks"
        description={`${counts.open} open · ${counts.today} for today${counts.overdue ? ` · ${counts.overdue} overdue` : ""}`}
        actions={
          <Button onClick={() => setDialog({ mode: "create", day: view === "today" ? today : null })}>
            <Plus /> New task
          </Button>
        }
      />

      <nav aria-label="Task views" className={PAGE_TABS.list}>
        {VIEWS.map((v) => (
          <Link
            key={v.id}
            href={v.href}
            aria-current={v.id === view ? "page" : undefined}
            className={cn(PAGE_TABS.item, v.id === view ? PAGE_TABS.active : PAGE_TABS.idle)}
          >
            {v.label}
            {v.id === "today" && counts.today > 0 && <span className="tabular text-xs text-muted-foreground">{counts.today}</span>}
            {v.id === "overdue" && counts.overdue > 0 && <span className="tabular text-xs text-destructive">{counts.overdue}</span>}
          </Link>
        ))}
      </nav>

      <Card className={PANEL_PAD}>
        <div className="flex flex-wrap items-center gap-2 pb-3">
          <div className="relative min-w-0 flex-1 basis-48">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter tasks" aria-label="Filter tasks" className="h-9 pl-8" maxLength={100} />
          </div>
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 w-auto">
            <option value="">All categories</option>
            <option value="none">No category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          {view !== "done" && (
            <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as SortMode | "due")} className="h-9 w-auto">
              <option value="due">Sort by date</option>
              <option value="priority">Sort by priority</option>
              <option value="manual">Sort by order added</option>
            </Select>
          )}
          {filtering && (
            <Button variant="ghost" size="sm" onClick={() => { setQ(""); setCategory(""); }}>
              <X /> Clear
            </Button>
          )}
        </div>

        {view !== "done" && view !== "overdue" && view !== "upcoming" && (
          <div className="pb-1">
            <QuickAdd onAdd={quickAdd} placeholder={view === "today" ? "Add a task for today" : "Add a task"} />
          </div>
        )}

        {filtered.length === 0 ? (
          <EmptyState
            compact
            className="m-1"
            icon={view === "done" ? <CheckCircle2 /> : <Inbox />}
            title={filtering ? "No tasks match" : EMPTY[view].title}
            description={filtering ? "Try a different filter." : EMPTY[view].description}
          />
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <section key={g.key} aria-label={g.label ?? undefined}>
                {g.label && <h2 className="text-eyebrow px-2 pb-1.5 pt-1 text-muted-foreground">{g.label}</h2>}
                <div className="divide-y divide-border">
                  {g.items.map((t) => (
                    <TaskItem
                      key={t.id}
                      task={t}
                      category={t.categoryId ? catById.get(t.categoryId) : undefined}
                      today={today}
                      showPlan={view !== "today"}
                      onToggle={(done) => actions.toggle(t, done)}
                      onEdit={() => setDialog({ mode: "edit", task: t })}
                      onDelete={() => actions.remove(t)}
                      menuExtra={
                        !t.completedAt &&
                        (t.day === today ? (
                          <DropdownMenuItem onSelect={() => plan(t, null)}>
                            <SunDim /> Remove from My Day
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => plan(t, today)}>
                            <Sun /> Add to My Day
                          </DropdownMenuItem>
                        ))
                      }
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </Card>

      <TaskDialog
        state={dialog}
        onClose={() => setDialog(null)}
        categories={categories}
        onSaved={(t) => setTasks((list) => (list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]))}
      />
    </div>
  );
}
