import type { ReactNode } from "react";
import { Toaster } from "sonner";
import { PlatformNavbar } from "@/components/platform/navbar";
import { getSessionUser } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export default async function PlatformLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  let user = null;
  try {
    user = await getSessionUser();
  } catch {
    user = null;
  }

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-tooltip)] focus:rounded-[var(--radius-input)] focus:border focus:border-ink focus:bg-cotton focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink"
      >
        Skip to main content
      </a>
      <PlatformNavbar
        user={
          user
            ? {
                userId: user.userId,
                name: user.name,
                email: user.email,
              }
            : null
        }
      />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <Toaster richColors position="top-right" />
    </div>
  );
}
