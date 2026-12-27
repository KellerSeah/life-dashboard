"use client";

import * as React from "react";
import { BrandLockup, BrandLogo } from "@/components/layout/brand";
import Link from "next/link";
import { useActionState } from "react";
import { KeyRound, Lock, ShieldCheck } from "lucide-react";
import {
  requestPasswordResetAction,
  setNewPasswordAction,
  signInAction,
  signOutAction,
  verifyMfaAction,
  type AuthFormState,
} from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";

function Header({ title, subtitle, icon }: { title: string; subtitle: string; icon?: React.ReactNode }) {
  return (
    <div className="mb-7 text-center">
      {icon ? (
        <>
          <BrandLogo className="mx-auto mb-7 flex h-6 w-fit" />
          <span className="mx-auto mb-5 flex size-10 items-center justify-center rounded-lg border border-border bg-card text-foreground [&_svg]:size-5">
            {icon}
          </span>
        </>
      ) : (
        <BrandLockup className="mb-7" logoClassName="h-7" />
      )}
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
    </div>
  );
}

function Message({ state, notice }: { state: AuthFormState; notice?: string }) {
  if (state?.error)
    return (
      <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-[13px] text-destructive">
        {state.error}
      </p>
    );
  const text = state?.notice ?? notice;
  if (text)
    return (
      <p role="status" className="rounded-lg bg-muted px-3 py-2 text-[13px] text-foreground">
        {text}
      </p>
    );
  return null;
}

const cardClass = "space-y-4 rounded-2xl border border-border bg-card p-6 shadow-lift";

export function LoginForm({ notice }: { notice?: string }) {
  const [state, action, pending] = useActionState(signInAction, undefined);
  const [tz, setTz] = React.useState("");
  React.useEffect(() => setTz(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  return (
    <>
      <Header title="Welcome back" subtitle="Sign in to your workspace." />
      <form action={action} className={cardClass}>
        <Message state={state} notice={notice} />
        <input type="hidden" name="timezone" value={tz} />
        <Field label="Email" htmlFor="email">
          <Input id="email" name="email" type="email" autoComplete="username" required autoFocus maxLength={254} defaultValue={state?.fields?.email} />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} />
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={pending}>
          Sign in
        </Button>
        <p className="text-center text-xs">
          <Link href="/forgot-password" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Forgot your password?
          </Link>
        </p>
      </form>
      <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <Lock className="size-3" /> Private workspace · new accounts can&apos;t be created here.
      </p>
    </>
  );
}

export function MfaForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(verifyMfaAction, undefined);
  return (
    <>
      <Header icon={<ShieldCheck />} title="Two-factor check" subtitle="Enter the 6-digit code from your authenticator app." />
      <form action={action} className={cardClass}>
        <Message state={state} />
        <input type="hidden" name="next" value={next} />
        <Field label="Authentication code" htmlFor="code">
          <Input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            className="text-center font-mono text-lg tracking-[0.4em]"
          />
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={pending}>
          Verify
        </Button>
      </form>
      <form action={signOutAction} className="mt-4 text-center">
        <button type="submit" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          Cancel and sign out
        </button>
      </form>
    </>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(requestPasswordResetAction, undefined);
  return (
    <>
      <Header icon={<KeyRound />} title="Reset your password" subtitle="We'll email a one-time link to the owner's address." />
      <form action={action} className={cardClass}>
        <Message state={state} />
        {!state?.notice && (
          <>
            <Field label="Email" htmlFor="email">
              <Input id="email" name="email" type="email" autoComplete="username" required autoFocus maxLength={254} />
            </Field>
            <Button type="submit" className="w-full" size="lg" loading={pending}>
              Send reset link
            </Button>
          </>
        )}
        <p className="text-center text-xs">
          <Link href="/login" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Back to sign in
          </Link>
        </p>
      </form>
    </>
  );
}

export function SetPasswordForm() {
  const [state, action, pending] = useActionState(setNewPasswordAction, undefined);
  return (
    <>
      <Header icon={<KeyRound />} title="Choose a new password" subtitle="Other devices will be signed out." />
      <form action={action} className={cardClass}>
        <Message state={state} />
        <Field label="New password" htmlFor="password" hint="12–72 characters. A long passphrase is best.">
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={72} autoFocus />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm">
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={12} maxLength={72} />
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={pending}>
          Update password
        </Button>
      </form>
    </>
  );
}
