import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { WelcomeFlow } from "@/components/onboarding/welcome-flow";

export const metadata: Metadata = { title: "Set up your workspace" };

/** First-run setup. Can be skipped, and re-run any time from Settings → Modules. */
export default async function WelcomePage() {
  const user = await requireUser();
  return <WelcomeFlow name={user.name} workspace={user.workspace} />;
}
