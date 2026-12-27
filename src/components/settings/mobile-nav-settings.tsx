"use client";

import * as React from "react";
import { Smartphone } from "lucide-react";
import type { WorkspacePrefs } from "@/lib/auth/session";
import { DEFAULT_MOBILE_NAV, landingCandidates, MOBILE_NAV_SLOTS, resolveMobileNav, resolveModules } from "@/lib/modules";
import { saveMobileNav } from "@/lib/actions/workspace";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";

/**
 * Bottom bar destinations on phones (Design 2.0, decision D3). Quick capture
 * and More are fixed; the three slots take any module that is on and built.
 * A slot whose module is later turned off falls back automatically.
 */
export function MobileNavCard({ workspace }: { workspace: WorkspacePrefs }) {
  const save = useSave();
  const mods = React.useMemo(() => resolveModules(workspace.modules), [workspace.modules]);
  const eligible = landingCandidates(mods);
  const current = resolveMobileNav(mods, workspace.mobileNav).map((m) => m.id as string);
  const [slots, setSlots] = React.useState<string[]>(current);
  React.useEffect(() => setSlots(resolveMobileNav(mods, workspace.mobileNav).map((m) => m.id as string)), [mods, workspace.mobileNav]);
  const [error, setError] = React.useState<string>();

  const choose = async (i: number, id: string) => {
    const next = [...slots];
    const other = next.indexOf(id);
    if (other >= 0 && other !== i) next[other] = next[i]; // swap instead of duplicating
    next[i] = id;
    setSlots(next);
    setError(undefined);
    const res = await save(() => saveMobileNav(next), { success: "Bottom bar updated", refresh: true });
    if (!res.ok) setError(res.error);
  };
  const reset = async () => {
    const res = await save(() => saveMobileNav(null), { success: "Bottom bar reset", refresh: true });
    if (!res.ok) setError(res.error);
  };
  const labels = ["Left", "Second", "After Capture"];

  return (
    <Card id="mobile-nav" className="scroll-mt-20">
      <CardHeader icon={<Smartphone />} title="Mobile navigation" description="The bottom bar on phones. Capture and More are always there." />
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: MOBILE_NAV_SLOTS }, (_, i) => (
            <Field key={i} label={labels[i]} htmlFor={`mobile-nav-${i}`}>
              <Select id={`mobile-nav-${i}`} value={slots[i] ?? ""} onChange={(e) => choose(i, e.target.value)}>
                {eligible.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id === "home" ? "Home (Dashboard)" : m.name}
                  </option>
                ))}
              </Select>
            </Field>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">Default: {DEFAULT_MOBILE_NAV.map((id) => mods.find((m) => m.id === id)?.name).join(", ")}.</p>
          <Button variant="ghost" size="sm" onClick={reset} disabled={!workspace.mobileNav}>
            Reset
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
