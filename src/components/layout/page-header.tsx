import { cn } from "@/lib/utils";

/**
 * Editorial page header (Design 2.0 Hybrid): optional uppercase eyebrow for
 * context (a date, a week), a large title, one line of supporting text built
 * from real data, and page actions aligned to the title's baseline.
 */
export function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  className,
}: {
  title: React.ReactNode;
  eyebrow?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4 pb-6 pt-2 sm:flex-row sm:items-end sm:justify-between md:pt-3", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="text-eyebrow mb-2.5 text-secondary-foreground">{eyebrow}</p>}
        <h1 className="text-[30px] font-semibold leading-[1.08] tracking-[-0.03em] md:text-[36px]">{title}</h1>
        {description && <p className="mt-2 text-[15px] text-secondary-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Shared style for page-level view switchers rendered as links (Tasks views, Calendar views…). */
export const PAGE_TABS = {
  list: "-mx-1 flex gap-1 overflow-x-auto px-1 pb-1",
  item: "flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[13.5px] font-medium transition-colors duration-[var(--duration-fast)] pointer-coarse:h-11",
  active: "bg-control-active text-foreground",
  idle: "text-secondary-foreground hover:bg-muted hover:text-foreground",
} as const;

/** Panel padding that matches dashboard widgets (density-aware). */
export const PANEL_PAD = "p-[calc(var(--density-pad)+4px)]";
