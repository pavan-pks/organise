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
    <div className="min-h-screen bg-slate-50 text-slate-950">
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
      <main>{children}</main>
      <Toaster richColors position="top-right" />
    </div>
  );
}
