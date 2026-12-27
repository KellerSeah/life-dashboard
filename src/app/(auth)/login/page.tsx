import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/auth-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

const REASONS: Record<string, string> = {
  expired: "For your security, please sign in again.",
  forbidden: "That account doesn't have access to this workspace.",
  "signed-out-everywhere": "You've been signed out on every device.",
  "link-expired": "That link is invalid or has expired. Request a new one.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  return <LoginForm notice={reason ? REASONS[reason] : undefined} />;
}
