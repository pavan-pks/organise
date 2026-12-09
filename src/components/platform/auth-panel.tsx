"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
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
          toast.success("Sample workspace ready");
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
            : "Could not open the sample workspace. Please try again.";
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
              ? "Welcome back to Organise"
              : "Workspace account created",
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
    <div id="auth-panel" className="stock p-6 sm:p-7">
      <div className="rounded-[var(--radius-input)] border border-rule bg-band-butter p-4">
        <p className="font-display text-sm font-semibold text-ink">
          Try a sample workspace
        </p>
        <p className="mt-1 text-xs leading-relaxed text-ink-2">
          Explore 3 pre-loaded venues, a live conference plan, and guest QR
          passes in one click.
        </p>
        <button
          type="button"
          onClick={handleDemoLogin}
          disabled={busy}
          className="btn-ink mt-3.5 w-full text-sm"
        >
          {isDemoPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Opening workspace...</span>
            </>
          ) : (
            <>
              <span>Open sample workspace</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </div>

      <div className="mt-5">
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="press-groove mb-5 grid grid-cols-2 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => {
              setMode("login");
              setErrorMsg(null);
            }}
            className={`min-h-9 rounded-[var(--radius-input)] text-sm font-medium transition-colors duration-[var(--dur-micro)] ${
              mode === "login"
                ? "bg-cotton text-ink shadow-[var(--shadow-card)]"
                : "text-muted hover:text-ink"
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            onClick={() => {
              setMode("signup");
              setErrorMsg(null);
            }}
            className={`min-h-9 rounded-[var(--radius-input)] text-sm font-medium transition-colors duration-[var(--dur-micro)] ${
              mode === "signup"
                ? "bg-cotton text-ink shadow-[var(--shadow-card)]"
                : "text-muted hover:text-ink"
            }`}
          >
            Create account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "signup" ? (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                Full name
              </label>
              <input
                id="auth-name"
                name="name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="field-input"
              />
            </div>
          ) : null}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Work email
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="organizer@company.com"
              className="field-input"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Password
            </label>
            <input
              id="auth-password"
              name="password"
              type="password"
              required
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={mode === "signup" ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "Minimum 6 characters" : "Enter your password"}
              className="field-input"
            />
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-error/30 bg-error/8 px-3.5 py-2.5 text-xs font-medium text-error"
            >
              {errorMsg}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="btn-card w-full text-sm"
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
                {mode === "login" ? "Sign in to workspace" : "Create organizer account"}
              </span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
