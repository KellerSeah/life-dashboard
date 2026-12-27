import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth/session";
import { todayInTimeZone } from "@/lib/dates";
import { AppShell } from "@/components/layout/app-shell";
import { Providers } from "@/components/layout/providers";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const collapsed = (await cookies()).get("ld_sidebar")?.value === "1";
  return (
    <Providers>
      <AppShell
        user={{ name: user.name, email: user.email }}
        modules={user.workspace.modules}
        mobileNav={user.workspace.mobileNav}
        theme={user.workspace.appearance.theme}
        density={user.workspace.appearance.density}
        today={todayInTimeZone(user.timezone)}
        initialCollapsed={collapsed}
      >
        {children}
      </AppShell>
    </Providers>
  );
}
