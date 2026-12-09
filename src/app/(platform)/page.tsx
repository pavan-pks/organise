import { redirect } from "next/navigation";
import {
  BrainCircuit,
  CalendarCheck2,
  Cpu,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { AuthPanel } from "@/components/platform/auth-panel";
import { getSessionUser } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

const AGENTS = [
  {
    step: "Agent 01",
    name: "Mastermind",
    provider: "Groq · qwen/qwen3.8-27b",
    icon: BrainCircuit,
    accent: "text-blue-700 bg-blue-50 border-blue-200",
    description:
      "Analyzes your prompt, venue capacity, and existing bookings to set INR category budget caps, risk hypotheses, and event-specific microsite modules.",
  },
  {
    step: "Agent 02",
    name: "Workhorse",
    provider: "Gemini · gemini-3.8-flash",
    icon: Cpu,
    accent: "text-emerald-700 bg-emerald-50 border-emerald-200",
    description:
      "Generates the complete run-of-show, itemized INR budget, countdown checklist, and dynamic public microsite — then patches flagged items on Iteration 2.",
  },
  {
    step: "Agent 03",
    name: "Devil's Advocate + Guardrails",
    provider: "Groq · openai/gpt-oss-120b + TS",
    icon: ShieldAlert,
    accent: "text-amber-700 bg-amber-50 border-amber-200",
    description:
      "Combines pure TypeScript math/overlap/collision checks with an adversarial LLM audit for setup buffers, per-head catering realism, and contingency reserves.",
  },
];

const GUARANTEES = [
  {
    icon: Wallet,
    title: "Zero Budget Overruns",
    detail: "Deterministic sum(planned) <= totalBudget enforcement in INR.",
  },
  {
    icon: CalendarCheck2,
    title: "Zero Schedule Clashes",
    detail: "Chronological interval lock with setup/teardown buffers & venue collision detection.",
  },
  {
    icon: QrCode,
    title: "Atomic Seat-Capped RSVP",
    detail: "PostgreSQL FOR UPDATE row locks prevent overbooking & generate instant QR passes.",
  },
  {
    icon: ShieldCheck,
    title: "White-Label Isolation",
    detail: "Attendee microsites expose zero Organise branding, budgets, or internal audits.",
  },
];

export default async function PlatformLandingPage() {
  let user = null;
  try {
    user = await getSessionUser();
  } catch {
    user = null;
  }

  if (user) {
    redirect("/dashboard");
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="space-y-8 lg:col-span-7">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1 text-xs font-semibold text-slate-700 shadow-2xs">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Live 3-Agent War Room + Deterministic Guardrails
            </span>
            <h1 className="text-4xl font-extrabold tracking-tight text-slate-950 sm:text-5xl">
              Three AI minds.{" "}
              <span className="text-blue-600">Zero event chaos.</span>
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Plan hackathons, workshops, and celebrations in seconds. A
              strategist, an executor, and a skeptical auditor collaborate in
              real time — verified by deterministic TypeScript math before a
              single rupee or seat is committed.
            </p>
          </div>

          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              How the 3-Agent War Room Works
            </h2>
            <div className="grid gap-3">
              {AGENTS.map((agent) => {
                const Icon = agent.icon;
                return (
                  <div
                    key={agent.name}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition-colors hover:border-slate-300"
                  >
                    <div className="flex items-start gap-3.5">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${agent.accent}`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                              {agent.step}
                            </span>
                            <h3 className="text-sm font-bold text-slate-950">
                              {agent.name}
                            </h3>
                          </div>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                            {agent.provider}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                          {agent.description}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {GUARANTEES.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white/80 p-3.5"
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      {item.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:sticky lg:top-24 lg:col-span-5">
          <AuthPanel />
        </div>
      </div>
    </div>
  );
}
