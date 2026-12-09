import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Organise — Event planning, budgets, and guest passes in one studio",
  description:
    "Turn an event brief into a conflict-free schedule, itemized INR budget, and branded guest pass microsite.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-dvh bg-paper text-ink font-body antialiased">
        {children}
      </body>
    </html>
  );
}
