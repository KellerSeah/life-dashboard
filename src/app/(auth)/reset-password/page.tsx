import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { SetPasswordForm } from "@/components/auth/auth-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Choose a new password" };

/** Reached from a password-reset email (recovery session). MFA is required first if enrolled. */
export default async function ResetPasswordPage() {
  await requireUser();
  return <SetPasswordForm />;
}
