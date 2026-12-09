import { redirect } from "next/navigation";
import {
  CalendarCheck2,
  QrCode,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { AuthPanel } from "@/components/platform/auth-panel";
import { getSessionUser } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

const WORKFLOW_STAGES = [
  {
    step: "01",
    tagBg: "bg-band-butter",
    title: "Brief and venue check",
    summary:
      "Enter your event goal, target date, headcount, and rupee budget. Organise checks venue capacity and existing bookings before drafting.",
    sampleLabel: "Venue status",
    sampleValue: "Main Auditorium, 180 capacity, Available",
  },
  {
    step: "02",
    tagBg: "bg-band-sky",
    title: "Schedule, budget, and checklist",
    summary:
      "Receive a conflict-free run-of-show, itemized INR cost sheet, and countdown prep tasks tuned to your venue and timing window.",
    sampleLabel: "Budget check",
    sampleValue: "₹72,500 planned of ₹75,000 cap",
  },
  {
    step: "03",
    tagBg: "bg-band-mint",
    title: "Branded guest microsite",
    summary:
      "Publish a clean registration page with live seat counts, custom RSVP questions, and scannable QR passes for door check-in.",
    sampleLabel: "Guest pass",
    sampleValue: "ORG-84F2A1C9 — Approved",
  },
];

const SAFEGUARDS = [
  {
    icon: Wallet,
    title: "Budget ceiling protection",
    detail:
      "Line items stay within your total rupee cap, and you can log actual spend against planned amounts.",
  },
  {
    icon: CalendarCheck2,
    title: "Conflict-free venue booking",
    detail:
      "Time blocks stay inside your event window and automatically block overlapping venue reservations.",
  },
  {
    icon: QrCode,
    title: "Capacity-locked registration",
    detail:
      "Confirmed RSVPs never exceed your seat limit; extra guests move cleanly to a managed waitlist.",
  },
  {
    icon: ShieldCheck,
    title: "Private organizer workspace",
    detail:
      "Public event pages show only schedules, FAQs, and passes, never your internal budgets or checklists.",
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
    <div>
      {/* Hero */}
      <section className="desk border-b border-rule py-12 lg:py-16">
        <div className="container grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-6 lg:col-span-7">
            <h1 className="font-display font-semibold text-ink">
              Plan events without spreadsheet chaos
            </h1>
            <p className="lead text-ink-2">
              Turn a short brief into a verified schedule, budget, and guest page.
            </p>

            <div className="grid max-w-xl grid-cols-1 gap-4 border-t border-rule pt-6 sm:grid-cols-3">
              <div>
                <p className="font-display text-sm font-semibold text-ink">
                  Run-of-show
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Overlap-checked blocks with setup buffers
                </p>
              </div>
              <div>
                <p className="font-display text-sm font-semibold text-ink">
                  Rupee ledger
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Planned caps and live spend tracking
                </p>
              </div>
              <div>
                <p className="font-display text-sm font-semibold text-ink">
                  QR guest passes
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Instant microsite and door check-in
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <AuthPanel />
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section id="workflow" className="border-b border-rule bg-paper-2/60 py-16 lg:py-24">
        <div className="container space-y-10">
          <div className="max-w-2xl space-y-3">
            <h2 className="font-display font-semibold text-ink">
              From a brief to a live guest page in minutes
            </h2>
            <p className="text-base text-muted">
              Every plan passes automated schedule, budget, and capacity checks
              before it reaches your workspace.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            {WORKFLOW_STAGES.map((stage) => (
              <article
                key={stage.step}
                className="stock flex flex-col justify-between p-6"
              >
                <div>
                  <span
                    className={`fig inline-flex rounded-[var(--radius-input)] border border-rule px-2.5 py-0.5 text-xs font-semibold text-ink ${stage.tagBg}`}
                  >
                    {stage.step}
                  </span>
                  <h3 className="mt-4 font-display text-lg font-semibold text-ink">
                    {stage.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    {stage.summary}
                  </p>
                </div>

                <div className="mt-6 border-t border-rule pt-4">
                  <p className="text-xs font-medium text-muted">
                    {stage.sampleLabel}
                  </p>
                  <p className="fig mt-1 text-sm font-medium text-ink">
                    {stage.sampleValue}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Safeguards */}
      <section id="safeguards" className="border-b border-rule bg-paper py-16 lg:py-24">
        <div className="container grid gap-10 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            <h2 className="font-display font-semibold text-ink">
              Guardrails built for real operations
            </h2>
            <p className="text-base text-muted">
              Keep your budgets accurate, your venues conflict-free, and your
              guest lists strictly within capacity.
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:col-span-8">
            {SAFEGUARDS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="stock p-6">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-input)] border border-rule bg-paper-2 text-ink">
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    </span>
                    <h3 className="font-display text-base font-semibold text-ink">
                      {item.title}
                    </h3>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-muted">
                    {item.detail}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-ink py-10 text-paper">
        <div className="container flex flex-wrap items-center justify-between gap-6">
          <div className="space-y-1">
            <span className="font-display text-lg font-semibold text-paper">
              organise.
            </span>
            <p className="text-sm text-paper/70">
              Event operations, budgeting, and guest passes for teams.
            </p>
          </div>
          <a
            href="#auth-panel"
            className="inline-flex min-h-10 items-center rounded-[var(--radius-input)] bg-accent px-4 text-sm font-semibold text-ink transition-opacity duration-[var(--dur-micro)] hover:opacity-90"
          >
            Sign in to studio
          </a>
        </div>
      </footer>
    </div>
  );
}
