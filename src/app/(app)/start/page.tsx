import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { landingHref, resolveModules } from "@/lib/modules";

/**
 * Where sign-in lands: first-run setup if it hasn't been done or skipped,
 * otherwise the start page chosen in Settings (Home if that page is off).
 */
export default async function StartPage() {
  const user = await requireUser();
  if (!user.workspace.onboarded) redirect("/welcome");
  redirect(landingHref(resolveModules(user.workspace.modules), user.workspace.landingPage));
}
