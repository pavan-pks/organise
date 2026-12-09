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
      <main className="flex-1">{children}</main>
      <Toaster richColors position="top-right" />
    </div>
  );
}
