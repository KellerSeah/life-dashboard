import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { getCurrentUser } from "@/lib/auth/session";
import { DEFAULT_APPEARANCE, htmlAttributes } from "@/lib/appearance";
import { BRAND } from "@/lib/brand";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
  description: BRAND.description,
  robots: { index: false, follow: false },
  // The icon is src/app/icon.svg (picked up automatically by Next.js).
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f7" },
    { media: "(prefers-color-scheme: dark)", color: "#101010" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Per-request CSP nonce from the middleware; Next.js applies it to its own scripts.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Saved appearance (accent, density, motion) is applied on the server so the
  // first paint is already right. Signed-out pages use the defaults.
  const user = await getCurrentUser().catch(() => null);
  const appearance = user?.workspace.appearance ?? DEFAULT_APPEARANCE;
  return (
    <html
      lang="en-SG"
      suppressHydrationWarning
      {...htmlAttributes(appearance)}
    >
      <body>
        <ThemeProvider attribute="class" defaultTheme={appearance.theme} enableSystem disableTransitionOnChange nonce={nonce}>
          {children}
          <Toaster
            position="bottom-right"
            toastOptions={{
              classNames: {
                toast:
                  "!rounded-lg !border-border !bg-popover !text-foreground !shadow-lift !font-sans",
                description: "!text-muted-foreground",
              },
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
