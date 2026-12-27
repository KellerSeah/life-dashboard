"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { confirmMfaEnrollment, removeMfa, startMfaEnrollment } from "@/lib/actions/auth";
import { useSave } from "@/components/layout/save-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Badge } from "@/components/ui/misc";

type Enrollment = { factorId: string; qrCode: string; secret: string };

/** TOTP (authenticator app) two-factor authentication via Supabase Auth MFA. */
export function MfaSection({ enrolled }: { enrolled: boolean }) {
  const save = useSave();
  const router = useRouter();
  const [enrollment, setEnrollment] = React.useState<Enrollment | null>(null);
  const [removing, setRemoving] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  const start = async () => {
    setBusy(true);
    const res = await save(() => startMfaEnrollment());
    setBusy(false);
    if (res.ok) {
      setCode("");
      setError(undefined);
      setEnrollment(res.data);
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollment) return;
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code.");
    setBusy(true);
    const res = await save(() => confirmMfaEnrollment(enrollment.factorId, code), { success: "Two-factor authentication is on" });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setEnrollment(null);
    router.refresh();
  };

  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return setError("Enter your current password.");
    setBusy(true);
    const res = await save(() => removeMfa(password), { success: "Two-factor authentication turned off" });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setRemoving(false);
    setPassword("");
    router.refresh();
  };

  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <p className="flex items-center gap-2 text-sm font-medium">
          Two-factor authentication
          {enrolled ? <Badge tone="success">On</Badge> : <Badge tone="warning">Off</Badge>}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {enrolled
            ? "A code from your authenticator app is required at every sign-in."
            : "Strongly recommended: require a code from an authenticator app at sign-in."}
        </p>
      </div>
      {enrolled ? (
        <Button variant="outline" size="sm" onClick={() => { setError(undefined); setRemoving(true); }}>
          <ShieldOff /> Turn off
        </Button>
      ) : (
        <Button size="sm" onClick={start} loading={busy && !enrollment}>
          <ShieldCheck /> Set up
        </Button>
      )}

      <Dialog open={!!enrollment} onOpenChange={(o) => !o && setEnrollment(null)}>
        {enrollment && (
          <DialogContent title="Set up two-factor authentication" description="Scan the QR code with an authenticator app (1Password, Google Authenticator, Authy…), then enter the 6-digit code it shows.">
            <form onSubmit={confirm} className="space-y-4" noValidate>
              <div className="flex flex-col items-center gap-3">
                {/* Supabase returns an SVG data URL; rendered as an image, never as HTML. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={enrollment.qrCode} alt="QR code for your authenticator app" className="size-44 rounded-lg bg-white p-2" />
                <details className="w-full text-xs text-muted-foreground">
                  <summary className="cursor-pointer text-center">Can&apos;t scan? Enter the key manually</summary>
                  <code className="mt-2 block break-all rounded-md bg-muted p-2 text-center font-mono text-foreground">{enrollment.secret}</code>
                </details>
              </div>
              <Field label="6-digit code" htmlFor="mfa-code" error={error}>
                <Input
                  id="mfa-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  className="text-center font-mono text-lg tracking-[0.4em]"
                />
              </Field>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEnrollment(null)}>Cancel</Button>
                <Button type="submit" loading={busy}>Turn on</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={removing} onOpenChange={setRemoving}>
        {removing && (
          <DialogContent title="Turn off two-factor authentication?" description="Your account will be protected by your password alone. Confirm with your current password.">
            <form onSubmit={remove} className="space-y-4" noValidate>
              <Field label="Current password" htmlFor="mfa-pw" error={error}>
                <Input id="mfa-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
              </Field>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setRemoving(false)}>Cancel</Button>
                <Button type="submit" variant="destructive" loading={busy}>Turn off</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
