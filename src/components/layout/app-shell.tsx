"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  CalendarPlus,
  LogOut,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Repeat,
  Search,
  Settings,
  Target,
  X,
} from "lucide-react";
import {
  isModuleActive,
  navSections,
  resolveMobileNav,
  resolveModules,
  type NavSection,
  type ResolvedModule,
} from "@/lib/modules";
import type { StoredModulePref } from "@/lib/db/schema";
import type { Density, ThemePref } from "@/lib/appearance";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/lib/actions/auth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
} from "@/components/ui/misc";
import { BrandLogo, BrandMark } from "./brand";
import { CommandPalette } from "./command-palette";
import { DensityControl } from "./density-control";
import { PageToolbarProvider } from "./page-toolbar";
import { isTyping, QuickCapture, type CaptureLink } from "./quick-capture";
import { SaveIndicator } from "./save-status";
import { ThemeSync, ThemeToggle } from "./theme-toggle";

const COLLAPSE_COOKIE = "ld_sidebar";

function useMedia(query: string, initial: boolean) {
  const [match, setMatch] = React.useState(initial);
  React.useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatch(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return match;
}

/** True while an on-screen keyboard has taken a large part of the viewport (phones). */
function useKeyboardOpen() {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setOpen(vv.height < window.innerHeight * 0.75);
    vv.addEventListener("resize", update);
    return () => vv.removeEventListener("resize", update);
  }, []);
  return open;
}

/**
 * Authenticated shell.
 *
 * - ≥1024px: sidebar on the shell material (wordmark, grouped navigation,
 *   collapsible to a lettermark rail) and an inset working canvas whose top
 *   row is the command toolbar: search, Capture, density, page controls
 *   (via <PageToolbar>) and the account menu.
 * - 768–1023px (tablet): the same canvas with a permanent icon rail.
 * - <768px (phone): a compact lettermark header and a bottom bar with up to
 *   three chosen destinations, a central Capture button and More (every
 *   enabled module, settings, appearance, account).
 *
 * The window is the only scroll container. Only modules that are on and built
 * appear anywhere. Sidebar collapse is a per-device cookie; everything else is
 * stored on the account.
 */
export function AppShell({
  user,
  modules: savedModules,
  mobileNav,
  theme,
  density,
  today,
  initialCollapsed,
  children,
}: {
  user: { name: string; email: string };
  modules: StoredModulePref[] | null;
  mobileNav: string[] | null;
  theme: ThemePref;
  density: Density;
  today: string;
  initialCollapsed: boolean;
  children: React.ReactNode;
}) {
  const mods = React.useMemo(() => resolveModules(savedModules), [savedModules]);
  const sections = React.useMemo(() => navSections(mods), [mods]);
  const barItems = React.useMemo(() => resolveMobileNav(mods, mobileNav), [mods, mobileNav]);
  const [collapsed, setCollapsed] = React.useState(initialCollapsed);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [captureOpen, setCaptureOpen] = React.useState(false);
  const [slot, setSlot] = React.useState<HTMLElement | null>(null);
  const isDesktop = useMedia("(min-width: 1024px)", true);
  const keyboardOpen = useKeyboardOpen();
  const rail = collapsed || !isDesktop;
  const pathname = usePathname();

  const can = React.useCallback((id: Parameters<typeof isModuleActive>[1]) => isModuleActive(mods, id), [mods]);
  const tasksOn = can("tasks");
  const captureLinks: CaptureLink[] = React.useMemo(
    () =>
      [
        can("calendar") && { label: "Event", href: "/calendar?new=1", icon: CalendarPlus },
        can("habits") && { label: "Habit", href: "/habits?new=1", icon: Repeat },
        can("goals") && { label: "Goal", href: "/goals?new=1", icon: Target },
      ].filter(Boolean) as CaptureLink[],
    [can],
  );

  React.useEffect(() => setMoreOpen(false), [pathname]);

  const toggle = React.useCallback(() => {
    setCollapsed((c) => {
      document.cookie = `${COLLAPSE_COOKIE}=${!c ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
      return !c;
    });
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        toggle();
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      // "N": quick capture, when not typing and Tasks is on.
      if (e.key.toLowerCase() === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && tasksOn && !isTyping(e.target)) {
        e.preventDefault();
        setCaptureOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, tasksOn]);

  const settings = mods.find((m) => m.id === "settings")!;

  return (
    <div className="min-h-dvh md:flex md:bg-sidebar">
      <ThemeSync saved={theme} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        Skip to content
      </a>

      {/* Sidebar: icon rail on tablets, full or collapsed on desktop. */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col bg-sidebar transition-[width] duration-[var(--duration-layout)] ease-[var(--ease-standard)] md:flex",
          "md:w-[68px]",
          collapsed ? "lg:w-[68px]" : "lg:w-[240px]",
        )}
      >
        <div className={cn("flex h-[76px] shrink-0 items-center", rail ? "justify-center" : "px-6")}>
          <Link href="/" aria-label={`${BRAND.name}: Dashboard`} className="flex items-center rounded-md outline-offset-4">
            {rail ? <BrandMark decorative className="size-7" /> : <BrandLogo decorative className="h-[26px]" />}
          </Link>
        </div>
        <SidebarNav sections={sections} pathname={pathname} rail={rail} />
        <div className={cn("mx-3 mb-3 space-y-0.5 border-t border-border pt-3", rail && "mx-2.5")}>
          <NavLink item={settings} active={isActive(pathname, "/settings")} rail={rail} />
          <button
            type="button"
            onClick={toggle}
            className={cn(
              "hidden h-nav-row w-full items-center gap-3 rounded-lg px-3 text-[14px] text-secondary-foreground transition-colors hover:bg-muted hover:text-foreground lg:flex",
              rail && "justify-center px-0",
            )}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={`${collapsed ? "Expand" : "Collapse"} sidebar (Ctrl/⌘ \\)`}
          >
            {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
            {!rail && "Collapse"}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col md:py-2 md:pr-2">
        {/* Shell-coloured strip that keeps the canvas inset while the window scrolls. */}
        <div aria-hidden className="sticky top-0 z-40 -mt-2 hidden h-2 shrink-0 bg-sidebar md:block" />
        <div className="flex flex-1 flex-col bg-background md:rounded-canvas md:border md:border-border">
          <PageToolbarProvider slot={slot}>
            {/* Command toolbar (tablet/desktop) and compact header (phone). */}
            <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-background px-4 md:top-2 md:-mx-px md:-mt-px md:h-[68px] md:rounded-t-canvas md:border-x md:border-t md:border-border md:px-6 lg:px-8">
              <Link href="/" aria-label={`${BRAND.name}: Dashboard`} className="mr-auto flex items-center rounded-md outline-offset-4 md:hidden">
                <BrandMark decorative className="size-7" />
              </Link>

              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="flex size-10 items-center justify-center rounded-lg text-secondary-foreground hover:bg-muted hover:text-foreground md:h-10 md:w-full md:max-w-[440px] md:justify-start md:gap-2.5 md:border md:border-border md:bg-card md:px-3.5 md:text-muted-foreground"
                aria-keyshortcuts="Meta+K Control+K"
                title="Search and commands (⌘K)"
              >
                <Search className="size-[18px] shrink-0" />
                {/* The visible text is the button's name; on phones it's visually hidden but still read. */}
                <span className="sr-only text-[14px] md:not-sr-only">Search…</span>
                <kbd aria-hidden className="ml-auto hidden rounded border border-border px-1.5 py-0.5 font-sans text-[11px] text-secondary-foreground md:inline">⌘K</kbd>
              </button>

              <div className="hidden md:block">
                <CaptureButton tasksOn={tasksOn} links={captureLinks} onCapture={() => setCaptureOpen(true)} />
              </div>

              <div className="flex items-center gap-2 md:ml-auto">
                <div ref={setSlot} className="contents" />
                <DensityControl initial={density} className="hidden xl:flex" />
                <SaveIndicator className="hidden lg:block" />
                <div className="hidden md:block">
                  <AccountMenu user={user} />
                </div>
              </div>
            </header>

            <main
              id="main"
              className={cn(
                "mx-auto w-full max-w-[1480px] flex-1 px-4 pt-2 md:px-6 md:pb-10 md:pt-4 lg:px-8",
                "pb-[calc(6rem+env(safe-area-inset-bottom))]",
              )}
            >
              {children}
            </main>
          </PageToolbarProvider>
        </div>
      </div>

      {/* Phone bottom bar */}
      <nav
        aria-label="Primary"
        className={cn(
          "fixed inset-x-0 bottom-0 z-40 border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden",
          keyboardOpen && "hidden",
        )}
      >
        <ul className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-2">
          {barItems.slice(0, 2).map((m) => (
            <BarLink key={m.id} item={m} active={isActive(pathname, m.href)} />
          ))}
          <li className="flex justify-center">
            {tasksOn ? (
              <button
                type="button"
                onClick={() => setCaptureOpen(true)}
                aria-label="Capture"
                className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-soft active:scale-95"
              >
                <Plus className="size-6" />
              </button>
            ) : (
              <CaptureButton tasksOn={false} links={captureLinks} onCapture={() => undefined} iconOnly />
            )}
          </li>
          {barItems.slice(2, 3).map((m) => (
            <BarLink key={m.id} item={m} active={isActive(pathname, m.href)} />
          ))}
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              className={cn("flex h-14 w-full flex-col items-center justify-center gap-1 rounded-lg text-[11px] text-muted-foreground", moreOpen && "text-foreground")}
            >
              <MoreHorizontal className="size-[22px]" />
              More
            </button>
          </li>
        </ul>
      </nav>

      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} sections={sections} settings={settings} pathname={pathname} user={user} />
      {tasksOn && <QuickCapture open={captureOpen} onOpenChange={setCaptureOpen} today={today} links={captureLinks} />}
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} modules={mods} today={today} />
    </div>
  );
}

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function CaptureButton({
  tasksOn,
  links,
  onCapture,
  iconOnly,
}: {
  tasksOn: boolean;
  links: CaptureLink[];
  onCapture: () => void;
  iconOnly?: boolean;
}) {
  const cls = iconOnly
    ? "flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground"
    : "flex h-10 shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-[14px] font-medium hover:bg-muted pointer-coarse:h-11";
  if (tasksOn)
    return (
      <button type="button" onClick={onCapture} className={cls}>
        <Plus className="size-[18px]" /> Capture
        <kbd className="hidden rounded border border-border px-1.5 py-0.5 font-sans text-[11px] text-secondary-foreground xl:inline">N</kbd>
      </button>
    );
  if (!links.length) return null;
  // Tasks is off: Capture offers the other record types that are on.
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cls} aria-label="Capture">
        <Plus className="size-[18px]" />
        {!iconOnly && "Capture"}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Create</DropdownMenuLabel>
        {links.map((l) => (
          <DropdownMenuItem key={l.href} asChild>
            <Link href={l.href}>
              <l.icon /> {l.label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarNav({ sections, pathname, rail }: { sections: NavSection[]; pathname: string; rail: boolean }) {
  return (
    <nav className={cn("scrollbar-thin flex-1 overflow-y-auto pb-3", rail ? "px-2.5" : "px-3")} aria-label="Main">
      {sections.map((section, i) => (
        <div
          key={section.id}
          role="group"
          aria-labelledby={rail ? undefined : `nav-${section.id}`}
          aria-label={rail ? section.label : undefined}
          className={cn("space-y-0.5", i > 0 && (rail ? "mt-3" : "mt-5"))}
        >
          {rail ? (
            i > 0 && <div aria-hidden className="mx-2 mb-3 border-t border-border" />
          ) : (
            <p id={`nav-${section.id}`} className="px-3 pb-1.5 text-[12.5px] font-medium text-muted-foreground">
              {section.label}
            </p>
          )}
          {section.items.map((item) => (
            <NavLink key={item.href} item={item} active={isActive(pathname, item.href)} rail={rail} />
          ))}
        </div>
      ))}
    </nav>
  );
}

function NavLink({ item, active, rail, onNavigate }: { item: ResolvedModule; active: boolean; rail: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  const el = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={rail ? item.name : undefined}
      className={cn(
        "flex h-nav-row items-center gap-3 rounded-lg px-3 text-[14px] transition-colors duration-[var(--duration-fast)]",
        rail && "justify-center px-0",
        // Selected: a raised neutral surface and full-strength label (monochrome, not accent-filled).
        active ? "bg-control-active font-medium text-foreground" : "text-secondary-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon className={cn("size-[18px] shrink-0", active ? "text-foreground" : "text-muted-foreground")} strokeWidth={1.75} />
      {!rail && <span className="truncate">{item.name}</span>}
    </Link>
  );
  return rail ? (
    <Tooltip side="right" content={item.name}>
      {el}
    </Tooltip>
  ) : (
    el
  );
}

function BarLink({ item, active }: { item: ResolvedModule; active: boolean }) {
  const Icon = item.icon;
  const label = item.id === "home" ? "Home" : item.name;
  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-14 flex-col items-center justify-center gap-1 rounded-lg text-[11px]",
          active ? "font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        <Icon className="size-[22px]" strokeWidth={active ? 2 : 1.75} />
        <span className="max-w-full truncate px-0.5">{label}</span>
      </Link>
    </li>
  );
}

function MoreSheet({
  open,
  onOpenChange,
  sections,
  settings,
  pathname,
  user,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sections: NavSection[];
  settings: ResolvedModule;
  pathname: string;
  user: { name: string; email: string };
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)] data-[state=open]:animate-fade-in md:hidden" />
        <DialogPrimitive.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto rounded-t-xl border-t border-border bg-sidebar px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 data-[state=open]:animate-rise md:hidden">
          <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-subtle" />
          <div className="mb-3 flex items-center justify-between">
            <DialogPrimitive.Title className="text-lg font-semibold">More</DialogPrimitive.Title>
            <DialogPrimitive.Close className="flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" aria-label="Close">
              <X className="size-5" />
            </DialogPrimitive.Close>
          </div>
          <DialogPrimitive.Description className="sr-only">Every enabled section, settings and your account</DialogPrimitive.Description>
          {sections.map((s) => (
            <section key={s.id} aria-label={s.label} className="mb-4">
              <h3 className="mb-2 text-xs font-medium text-muted-foreground">{s.label}</h3>
              <ul className="grid grid-cols-3 gap-2">
                {s.items.map((m) => {
                  const Icon = m.icon;
                  const active = isActive(pathname, m.href);
                  return (
                    <li key={m.id}>
                      <Link
                        href={m.href}
                        aria-current={active ? "page" : undefined}
                        onClick={() => onOpenChange(false)}
                        className={cn(
                          "flex h-20 flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card text-[12.5px]",
                          active && "bg-control-active font-medium",
                        )}
                      >
                        <Icon className="size-5" strokeWidth={1.75} />
                        {m.id === "home" ? "Home" : m.name}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <div className="space-y-3 border-t border-border pt-4">
            <ThemeToggle />
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium">{user.name}</p>
                <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              </div>
              <Link href={settings.href} onClick={() => onOpenChange(false)} className="flex h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 text-[13px] font-medium">
                <Settings className="size-4" /> Settings
              </Link>
            </div>
            <p className="text-xs text-muted-foreground">
              <Link href="/settings#mobile-nav" onClick={() => onOpenChange(false)} className="underline underline-offset-4">
                Choose what&apos;s in the bottom bar
              </Link>
            </p>
            <form action={signOutAction}>
              <button type="submit" className="flex h-11 w-full items-center justify-center gap-2 rounded-lg text-[13px] text-secondary-foreground hover:bg-muted">
                <LogOut className="size-4" /> Sign out
              </button>
            </form>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function AccountMenu({ user }: { user: { name: string; email: string } }) {
  const initials =
    user.name
      .split(/\s+/)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "·";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex size-9 items-center justify-center rounded-full bg-muted text-[12px] font-semibold text-foreground ring-1 ring-border hover:ring-input pointer-coarse:size-11"
        aria-label="Account"
      >
        {initials}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <div className="px-2.5 py-2">
          <p className="truncate text-[13px] font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </div>
        <DropdownMenuSeparator />
        <div className="px-2 py-1.5">
          <ThemeToggle />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings /> Settings
          </Link>
        </DropdownMenuItem>
        <form action={signOutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut /> Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
