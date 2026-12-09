import type { ReactNode } from "react";
import { Toaster } from "sonner";

export default function PublicEventLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      {children}
      <Toaster richColors position="top-center" />
    </div>
  );
}
