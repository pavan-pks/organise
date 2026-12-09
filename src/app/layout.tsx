import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Organise — Three AI minds. Zero event chaos.",
  description:
    "AI-powered event planning studio with three specialized agents, deterministic guardrails, and white-label event microsites.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-slate-950 font-sans antialiased selection:bg-blue-100 selection:text-blue-900">
        {children}
      </body>
    </html>
  );
}
