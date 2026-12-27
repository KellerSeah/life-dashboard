import type { Metadata } from "next";
import { MfaForm } from "@/components/auth/auth-forms";
import { safeNextPath } from "@/lib/security-headers";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Two-factor verification" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return <MfaForm next={safeNextPath(next)} />;
}
