"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowRight, Loader2, Sparkles, UserCheck } from "lucide-react";
import { toast } from "sonner";
import {
  demoLoginAction,
  loginAction,
  signupAction,
} from "@/actions/auth";

export function AuthPanel() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [isDemoPending, setIsDemoPending] = useState(false);

  const handleDemoLogin = () => {
    setErrorMsg(null);
    setIsDemoPending(true);
    startTransition(async () => {
      try {
        const res = await demoLoginAction();
        if (res.ok) {
          toast.success("Signed in as Demo Organizer!");
          router.push(res.redirectTo);
          router.refresh();
        } else {
          setErrorMsg(res.error);
          toast.error(res.error);
          setIsDemoPending(false);
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Demo login failed. Check database configuration.";
        setErrorMsg(message);
        toast.error(message);
        setIsDemoPending(false);
      }
    });
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);

    startTransition(async () => {
      try {
        const res =
          mode === "login"
            ? await loginAction({ email, password })
            : await signupAction({ name, email, password });

        if (res.ok) {
          toast.success(
            mode === "login"
              ? "Welcome back to Organise."
              : "Organizer account created!",
          );
          router.push(res.redirectTo);
          router.refresh();
        } else {
          setErrorMsg(res.error);
          toast.error(res.error);
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Authentication error. Please try again.";
        setErrorMsg(message);
        toast.error(message);
      }
    });
  };

  const busy = isPending || isDemoPending;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50/70 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Instant Judge &amp; Demo Access
            </p>
            <p className="mt-1 text-sm text-slate-700">
              Auto-seeds 3 venues, a sample conference with audit logs, and
              guest passes in one click.
            </p>
          </div>
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
        </div>
        <button
          type="button"
          onClick={handleDemoLogin}
          disabled={busy}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isDemoPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Preparing Demo Studio...</span>
            </>
          ) : (
            <>
              <UserCheck className="h-4 w-4" />
              <span>Demo Organizer Login</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </div>

      <div className="relative mb-6 flex items-center">
        <div className="grow border-t border-slate-200" />
        <span className="mx-3 text-xs font-medium uppercase tracking-wider text-slate-400">
          Or sign in with email
        </span>
        <div className="grow border-t border-slate-200" />
      </div>

      <div
        role="tablist"
        aria-label="Authentication mode"
        className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          onClick={() => {
            setMode("login");
            setErrorMsg(null);
          }}
          className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
            mode === "login"
              ? "bg-white text-slate-950 shadow-xs"
              : "text-slate-600 hover:text-slate-950"
          }`}
        >
          Login
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signup"}
          onClick={() => {
            setMode("signup");
            setErrorMsg(null);
          }}
          className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
            mode === "signup"
              ? "bg-white text-slate-950 shadow-xs"
              : "text-slate-600 hover:text-slate-950"
          }`}
        >
          Sign Up
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === "signup" ? (
          <div>
            <label
              htmlFor="auth-name"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
            >
              Organizer Name
            </label>
            <input
              id="auth-name"
              name="name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aarav Sharma"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
        ) : null}

        <div>
          <label
            htmlFor="auth-email"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
          >
            Email Address
          </label>
          <input
            id="auth-email"
            name="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="organizer@campus.edu"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        <div>
          <label
            htmlFor="auth-password"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
          >
            Password
          </label>
          <input
            id="auth-password"
            name="password"
            type="password"
            required
            minLength={mode === "signup" ? 6 : 1}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === "signup" ? "Minimum 6 characters" : "••••••••"}
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
          >
            {errorMsg}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending && !isDemoPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>
                {mode === "login" ? "Signing in..." : "Creating account..."}
              </span>
            </>
          ) : (
            <span>
              {mode === "login" ? "Sign In to Studio" : "Create Organizer Account"}
            </span>
          )}
        </button>
      </form>
    </div>
  );
}
