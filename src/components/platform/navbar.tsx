"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import {
  Building2,
  LayoutDashboard,
  LogOut,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { logoutAction } from "@/actions/auth";

export interface NavbarUser {
  userId: number;
  name: string;
  email: string;
}

interface PlatformNavbarProps {
  user: NavbarUser | null;
}

export function PlatformNavbar({ user }: PlatformNavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleLogout = () => {
    startTransition(async () => {
      try {
        const res = await logoutAction();
        if (res.ok) {
          toast.success("Signed out cleanly.");
          router.push(res.redirectTo);
          router.refresh();
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error("Failed to sign out. Please try again.");
      }
    });
  };

  const navItems = [
    {
      href: "/dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
      active:
        pathname === "/dashboard" || pathname.startsWith("/events/"),
    },
    {
      href: "/venues",
      label: "Venues",
      icon: Building2,
      active: pathname.startsWith("/venues"),
    },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link
            href={user ? "/dashboard" : "/"}
            className="flex items-center gap-2.5 text-slate-950 transition-opacity hover:opacity-80"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-xs">
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="text-lg font-bold tracking-tight">organise.</span>
          </Link>

          {user ? (
            <nav aria-label="Organizer Studio" className="flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                      item.active
                        ? "bg-blue-50 text-blue-700"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          ) : null}
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <div className="hidden items-center gap-2.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 sm:flex">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="leading-tight">
                  <p className="text-xs font-semibold text-slate-900">
                    {user.name}
                  </p>
                  <p className="text-[11px] text-slate-500">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={isPending}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" />
                <span>{isPending ? "Signing out..." : "Sign Out"}</span>
              </button>
            </>
          ) : (
            <span className="hidden rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 sm:inline-flex">
              3-Agent Event Operations Studio
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
