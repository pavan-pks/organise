"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { Building2, CalendarDays, LogOut } from "lucide-react";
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
          toast.success("Signed out");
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
      label: "Events",
      icon: CalendarDays,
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
    <header className="sticky top-0 z-[var(--z-sticky-nav)] border-b border-rule bg-paper/95 backdrop-blur-xs">
      <div className="container flex h-16 items-center justify-between gap-4">
        <div className="flex items-center gap-8">
          <Link
            href={user ? "/dashboard" : "/"}
            aria-label="Organise home"
            className="flex items-center gap-2.5 text-ink transition-opacity duration-[var(--dur-micro)] hover:opacity-80"
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 256 256"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path
                fill="#161615"
                fillRule="evenodd"
                d="M68 24H188A44 44 0 0 1 232 68V188A44 44 0 0 1 188 232H68A44 44 0 0 1 24 188V68A44 44 0 0 1 68 24ZM72 46A26 26 0 0 0 46 72V184A26 26 0 0 0 72 210H184A26 26 0 0 0 210 184V72A26 26 0 0 0 184 46H72Z"
              />
              <rect x="70" y="74" width="82" height="24" rx="12" fill="#161615" />
              <rect x="92" y="116" width="94" height="24" rx="12" fill="#161615" />
              <rect x="70" y="158" width="66" height="24" rx="12" fill="#161615" />
              <circle cx="168" cy="170" r="15" fill="#F5B700" />
            </svg>
            <span className="font-display text-lg font-semibold tracking-tight text-ink">
              organise.
            </span>
          </Link>

          {user ? (
            <nav aria-label="Workspace navigation" className="flex items-center gap-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-input)] px-3 text-sm font-medium transition-colors duration-[var(--dur-micro)] ${
                      item.active
                        ? "border border-rule bg-cotton text-ink shadow-[var(--shadow-card)]"
                        : "border border-transparent text-muted hover:bg-paper-2 hover:text-ink"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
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
              <div className="hidden items-center gap-2.5 rounded-[var(--radius-input)] border border-rule bg-cotton px-3 py-1 sm:flex">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-paper-2 text-xs font-semibold text-ink">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="leading-tight">
                  <p className="text-xs font-medium text-ink">{user.name}</p>
                  <p className="text-xs text-muted">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={isPending}
                className="btn-card min-h-9 px-3 text-sm"
              >
                <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{isPending ? "Signing out..." : "Sign out"}</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-5 text-sm font-medium text-muted">
              <a href="#workflow" className="hidden hover:text-ink sm:inline">
                How it works
              </a>
              <a href="#safeguards" className="hidden hover:text-ink sm:inline">
                Safeguards
              </a>
              <a href="#auth-panel" className="btn-ink min-h-9 px-4 text-sm">
                Start planning
              </a>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
