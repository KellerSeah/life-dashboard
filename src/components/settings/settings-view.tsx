"use client";

import { MobileNavCard } from "./mobile-nav-settings";
import * as React from "react";
import { Download, Globe, KeyRound, LogOut, Pencil, Plus, Tags, Trash2, User } from "lucide-react";
import type { TaskCategory } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth/session";
import { changePasswordAction, signOutEverywhereAction } from "@/lib/actions/auth";
import { MfaSection } from "./mfa-section";
import { createCategory, deleteCategory, updateCategory, updatePreferences, updateProfile } from "@/lib/actions/settings";
import { ACCENT_COLORS, cn, SUPPORTED_CURRENCIES } from "@/lib/utils";
import { useSave } from "@/components/layout/save-status";
import { AppearanceCard, ModulesCard } from "./workspace-settings";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";

const SECTIONS = [
  { id: "account", label: "Account" },
  { id: "workspace", label: "Workspace" },
  { id: "appearance", label: "Appearance" },
  { id: "productivity", label: "Productivity" },
  { id: "security", label: "Security & Privacy" },
  { id: "data", label: "Data & Storage" },
] as const;

/**
 * Settings in categories (Design 2.0). Every existing card, action and anchor
 * (#modules, #mobile-nav) is kept; only the arrangement changed. A sticky
 * category list on desktop, scrollable chips on smaller screens; the current
 * category is tracked while scrolling.
 */
export function SettingsView({ user, categories }: { user: SessionUser; categories: TaskCategory[] }) {
  const [current, setCurrent] = React.useState<string>(SECTIONS[0].id);
  React.useEffect(() => {
    const els = SECTIONS.map((x) => document.getElementById(x.id)).filter((el): el is HTMLElement => !!el);
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setCurrent(visible.target.id);
      },
      { rootMargin: "-90px 0px -60% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const section = (id: (typeof SECTIONS)[number]["id"], children: React.ReactNode) => (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 space-y-density-gap">
      <h2 id={`${id}-h`} className="text-[20px] font-semibold tracking-tight">
        {SECTIONS.find((x) => x.id === id)!.label}
      </h2>
      {children}
    </section>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <nav aria-label="Settings categories" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:sticky lg:top-24 lg:mx-0 lg:flex-col lg:self-start lg:overflow-visible lg:px-0">
        {SECTIONS.map((x) => (
          <a
            key={x.id}
            href={`#${x.id}`}
            aria-current={current === x.id ? "location" : undefined}
            className={cn(
              "flex h-9 shrink-0 items-center rounded-lg px-3 text-[14px] transition-colors duration-[var(--duration-fast)] pointer-coarse:h-11",
              current === x.id ? "bg-control-active font-medium text-foreground" : "text-secondary-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {x.label}
          </a>
        ))}
      </nav>
      <div className="min-w-0 max-w-3xl space-y-10 [&_section>*]:min-w-0">
        {section("account", (
          <>
            <ProfileCard user={user} />
            <PreferencesCard user={user} />
          </>
        ))}
        {section("workspace", (
          <>
            <ModulesCard workspace={user.workspace} />
            <MobileNavCard workspace={user.workspace} />
          </>
        ))}
        {section("appearance", <AppearanceCard appearance={user.workspace.appearance} />)}
        {section("productivity", <CategoriesCard categories={categories} />)}
        {section("security", <SecurityCard mfaEnrolled={user.mfaEnrolled} />)}
        {section("data", <DataCard />)}
      </div>
    </div>
  );
}

function ProfileCard({ user }: { user: SessionUser }) {
  const save = useSave();
  const [name, setName] = React.useState(user.name);
  const [busy, setBusy] = React.useState(false);
  const dirty = name !== user.name;

  return (
    <Card>
      <CardHeader icon={<User />} title="Profile" />
      <CardBody>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            await save(() => updateProfile({ name }), { success: "Profile updated", refresh: true });
            setBusy(false);
          }}
        >
          <Field label="Name" htmlFor="profile-name" hint="Used in your greeting.">
            <Input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </Field>
          <Field label="Email" htmlFor="profile-email" hint="Your sign-in email is managed in Supabase Auth.">
            <Input id="profile-email" type="email" value={user.email} readOnly disabled />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={!dirty} loading={busy}>
              Save profile
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function PreferencesCard({ user }: { user: SessionUser }) {
  const save = useSave();
  const zones = React.useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return [user.timezone];
    }
  }, [user.timezone]);
  const [browserTz, setBrowserTz] = React.useState<string>();
  React.useEffect(() => setBrowserTz(Intl.DateTimeFormat().resolvedOptions().timeZone), []);

  const update = (patch: Partial<{ currency: string; timezone: string }>) =>
    save(() => updatePreferences({ currency: user.currency, timezone: user.timezone, ...patch }), { refresh: true });

  return (
    <Card>
      <CardHeader icon={<Globe />} title="Region" description="Changes save automatically" />
      <CardBody className="space-y-4">
        <Field label="Currency" htmlFor="pref-currency" hint="Used by the finance and freelance sections.">
          <Select id="pref-currency" defaultValue={user.currency} onChange={(e) => update({ currency: e.target.value })}>
            {SUPPORTED_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Timezone"
          htmlFor="pref-tz"
          hint={
            browserTz && browserTz !== user.timezone
              ? `Your device is set to ${browserTz}.`
              : "Decides when your day starts and ends."
          }
        >
          <Select id="pref-tz" key={user.timezone} defaultValue={user.timezone} onChange={(e) => update({ timezone: e.target.value })}>
            {!zones.includes(user.timezone) && <option value={user.timezone}>{user.timezone}</option>}
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </Select>
        </Field>
        {browserTz && browserTz !== user.timezone && (
          <Button variant="outline" size="sm" onClick={() => update({ timezone: browserTz })}>
            Use {browserTz.replace(/_/g, " ")}
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

function CategoriesCard({ categories: initial }: { categories: TaskCategory[] }) {
  const save = useSave();
  const confirm = useConfirm();
  const [categories, setCategories] = React.useState(initial);
  React.useEffect(() => setCategories(initial), [initial]);
  const [dialog, setDialog] = React.useState<{ category?: TaskCategory } | null>(null);

  const remove = async (c: TaskCategory) => {
    const ok = await confirm({
      title: `Delete "${c.name}"?`,
      description: "Tasks in this category are kept and become uncategorised. This can't be undone.",
    });
    if (!ok) return;
    setCategories((l) => l.filter((x) => x.id !== c.id));
    await save(() => deleteCategory(c.id), { success: "Category deleted" });
  };

  return (
    <Card>
      <CardHeader
        icon={<Tags />}
        title="Task categories"
        description="Group tasks by area of life"
        action={
          <Button size="sm" variant="outline" onClick={() => setDialog({})}>
            <Plus /> Add
          </Button>
        }
      />
      <CardBody>
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">No categories yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2">
                <span className="size-3 rounded-full" style={{ background: c.color }} />
                <span className="flex-1 text-sm">{c.name}</span>
                <Button size="icon-sm" variant="ghost" onClick={() => setDialog({ category: c })} aria-label={`Edit ${c.name}`}>
                  <Pencil />
                </Button>
                <Button size="icon-sm" variant="ghost" onClick={() => remove(c)} aria-label={`Delete ${c.name}`} className="hover:text-destructive">
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <CategoryDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onCreated={(c) => setCategories((l) => [...l, c])}
      />
    </Card>
  );
}

function CategoryDialog({
  state,
  onClose,
  onCreated,
}: {
  state: { category?: TaskCategory } | null;
  onClose: () => void;
  onCreated: (c: TaskCategory) => void;
}) {
  const save = useSave();
  const editing = state?.category;
  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState<string>(ACCENT_COLORS[0].value);
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!state) return;
    setName(editing?.name ?? "");
    setColor(editing?.color ?? ACCENT_COLORS[0].value);
    setError(undefined);
  }, [state, editing]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Name is required.");
    setBusy(true);
    const res = editing
      ? await save(() => updateCategory(editing.id, { name, color }))
      : await save(() => createCategory({ name, color }));
    setBusy(false);
    if (!res.ok) return setError(res.error);
    if (!editing && res.data) onCreated(res.data as TaskCategory);
    onClose();
  };

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      {state && (
        <DialogContent title={editing ? "Edit category" : "New category"}>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <Field label="Name" htmlFor="cat-name" error={error}>
              <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus aria-invalid={!!error} />
            </Field>
            <Field label="Colour">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
                {ACCENT_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={color === c.value}
                    aria-label={c.label}
                    title={c.label}
                    onClick={() => setColor(c.value)}
                    className={cn(
                      "size-8 rounded-full ring-offset-2 ring-offset-popover transition-transform hover:scale-110",
                      color === c.value && "ring-2 ring-foreground",
                    )}
                    style={{ background: c.value }}
                  />
                ))}
              </div>
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                {editing ? "Save" : "Add category"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}

function SecurityCard({ mfaEnrolled }: { mfaEnrolled: boolean }) {
  const save = useSave();
  const confirm = useConfirm();
  const [form, setForm] = React.useState({ current: "", next: "", confirm: "" });
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.next.length < 12) return setError("New password must be at least 12 characters.");
    if (form.next !== form.confirm) return setError("New passwords do not match.");
    setError(undefined);
    setBusy(true);
    const res = await save(() => changePasswordAction(form), { success: "Password changed. Other devices were signed out." });
    setBusy(false);
    if (res.ok) setForm({ current: "", next: "", confirm: "" });
    else setError(res.error);
  };

  return (
    <Card>
      <CardHeader icon={<KeyRound />} title="Security" />
      <CardBody className="space-y-6">
        <MfaSection enrolled={mfaEnrolled} />
        <form onSubmit={submit} className="space-y-3 border-t border-border pt-5" noValidate>
          <p className="text-sm font-medium">Change password</p>
          <Field label="Current password" htmlFor="pw-current">
            <Input id="pw-current" type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="New password" htmlFor="pw-next">
              <Input id="pw-next" type="password" autoComplete="new-password" maxLength={72} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
            </Field>
            <Field label="Confirm new password" htmlFor="pw-confirm">
              <Input id="pw-confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
            </Field>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end">
            <Button type="submit" loading={busy} disabled={!form.current || !form.next}>
              Change password
            </Button>
          </div>
        </form>
        <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
          <div>
            <p className="text-sm font-medium">Sign out everywhere</p>
            <p className="text-xs text-muted-foreground">Ends every session, including this one.</p>
          </div>
          <Button
            variant="outline"
            onClick={async () => {
              if (await confirm({ title: "Sign out of all devices?", description: "You'll need to sign in again everywhere.", confirmLabel: "Sign out", destructive: false }))
                await signOutEverywhereAction();
            }}
          >
            <LogOut /> Sign out all
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

function DataCard() {
  return (
    <Card>
      <CardHeader icon={<Download />} title="Data & backup" />
      <CardBody className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Download a complete JSON backup of everything you&apos;ve entered — tasks, priorities, goals, reflections,
          activities, books, categories and settings. It contains no passwords or session data, but it does contain
          your private notes: store it somewhere encrypted.
        </p>
        <Button asChild variant="outline">
          <a href="/api/export" download>
            <Download /> Export backup (JSON)
          </a>
        </Button>
      </CardBody>
    </Card>
  );
}
