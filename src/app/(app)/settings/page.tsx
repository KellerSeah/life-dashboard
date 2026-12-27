import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { getCategories } from "@/lib/queries";
import { PageHeader } from "@/components/layout/page-header";
import { SettingsView } from "@/components/settings/settings-view";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const categories = await getCategories(user.id);
  return (
    <>
      <PageHeader eyebrow="System" title="Settings" description="Your account, workspace, appearance, security and data." />
      <SettingsView user={user} categories={categories} />
    </>
  );
}
