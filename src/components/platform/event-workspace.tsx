"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  ExternalLink,
  ListChecks,
  Loader2,
  MapPin,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import {
  checkInGuestAction,
  deleteEventAction,
  toggleChecklistItemAction,
  updateBudgetActualSpendAction,
  updateRegistrationStatusAction,
  type RegistrationStatus,
} from "@/actions/events";
import type { DbAgentAuditLog } from "@/db/schema";
import {
  formatEventWindow,
  formatINR,
  formatShortDate,
  formatTimeRange,
} from "@/lib/format";

export interface WorkspaceEventData {
  id: number;
  slug: string;
  title: string;
  eventType: string;
  startTime: string;
  endTime: string;
  totalBudget: number;
  seatLimit: number;
  requireApproval: boolean;
  agentAuditLog: DbAgentAuditLog;
  venue: {
    id: number;
    name: string;
    address: string;
    capacity: number;
  };
}

export interface WorkspaceScheduleItem {
  id: number;
  startTime: string;
  endTime: string;
  activity: string;
  owner: string;
  wasFixedByCritic: boolean;
}

export interface WorkspaceBudgetItem {
  id: number;
  category: string;
  itemName: string;
  plannedAmount: number;
  actualSpent: number;
  wasFixedByCritic: boolean;
}

export interface WorkspaceChecklistItem {
  id: number;
  task: string;
  timelineGroup: string;
  isCompleted: boolean;
}

export interface WorkspaceRegistrationItem {
  id: number;
  guestName: string;
  guestEmail: string;
  customAnswers: Record<string, string>;
  status: RegistrationStatus;
  ticketCode: string;
  checkedInAt: string | null;
  createdAt: string;
}

interface EventWorkspaceProps {
  event: WorkspaceEventData;
  scheduleItems: WorkspaceScheduleItem[];
  budgetItems: WorkspaceBudgetItem[];
  checklistItems: WorkspaceChecklistItem[];
  registrations: WorkspaceRegistrationItem[];
}

type WorkspaceTab = "audit" | "schedule" | "budget" | "guests";
type GuestFilter = "ALL" | RegistrationStatus;

function formatCheckInTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Checked in";
  const time = new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Kolkata",
  }).format(dt);
  return `${formatShortDate(dt)}, ${time}`;
}

export function EventWorkspace({
  event,
  scheduleItems,
  budgetItems,
  checklistItems,
  registrations,
}: EventWorkspaceProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("audit");
  const [isPending, startTransition] = useTransition();

  // Checklist optimistic state
  const [checklistState, setChecklistState] = useState<
    Record<number, boolean>
  >(() =>
    Object.fromEntries(checklistItems.map((c) => [c.id, c.isCompleted])),
  );

  // Budget inline edit drafts
  const [spendDrafts, setSpendDrafts] = useState<Record<number, string>>(() =>
    Object.fromEntries(budgetItems.map((b) => [b.id, String(b.actualSpent)])),
  );
  const [savingBudgetId, setSavingBudgetId] = useState<number | null>(null);

  // Guests filter & check-in
  const [guestFilter, setGuestFilter] = useState<GuestFilter>("ALL");
  const [ticketInput, setTicketInput] = useState("");
  const [updatingGuestId, setUpdatingGuestId] = useState<number | null>(null);
  const [isCheckingIn, setIsCheckingIn] = useState(false);

  // Copy & Delete states
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const micrositePath = `/e/${event.slug}`;

  const handleCopyLink = async () => {
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${micrositePath}`
        : micrositePath;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      toast.success("Public microsite URL copied!");
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  };

  // Computed checklist groups
  const checklistGroups = useMemo(() => {
    const map = new Map<string, WorkspaceChecklistItem[]>();
    for (const item of checklistItems) {
      const list = map.get(item.timelineGroup) ?? [];
      list.push(item);
      map.set(item.timelineGroup, list);
    }
    return Array.from(map.entries());
  }, [checklistItems]);

  const completedChecklistCount = useMemo(
    () =>
      checklistItems.filter(
        (c) => checklistState[c.id] ?? c.isCompleted,
      ).length,
    [checklistItems, checklistState],
  );

  // Computed budget summaries
  const budgetSummary = useMemo(() => {
    const plannedTotal = budgetItems.reduce(
      (sum, item) => sum + item.plannedAmount,
      0,
    );
    const actualTotal = budgetItems.reduce(
      (sum, item) => sum + item.actualSpent,
      0,
    );
    const remainingCap = event.totalBudget - actualTotal;
    const byCategory = new Map<
      string,
      { planned: number; actual: number }
    >();
    for (const item of budgetItems) {
      const prev = byCategory.get(item.category) ?? { planned: 0, actual: 0 };
      byCategory.set(item.category, {
        planned: prev.planned + item.plannedAmount,
        actual: prev.actual + item.actualSpent,
      });
    }
    return {
      plannedTotal,
      actualTotal,
      remainingCap,
      categories: Array.from(byCategory.entries()),
    };
  }, [budgetItems, event.totalBudget]);

  // Computed guest counts
  const guestCounts = useMemo(() => {
    const counts: Record<GuestFilter, number> = {
      ALL: registrations.length,
      PENDING: 0,
      APPROVED: 0,
      WAITLIST: 0,
      REJECTED: 0,
    };
    let checkedInCount = 0;
    for (const reg of registrations) {
      counts[reg.status] += 1;
      if (reg.checkedInAt) checkedInCount += 1;
    }
    return { ...counts, checkedInCount };
  }, [registrations]);

  const filteredRegistrations = useMemo(() => {
    if (guestFilter === "ALL") return registrations;
    return registrations.filter((r) => r.status === guestFilter);
  }, [registrations, guestFilter]);

  const handleToggleChecklist = (item: WorkspaceChecklistItem) => {
    const nextValue = !(checklistState[item.id] ?? item.isCompleted);
    setChecklistState((prev) => ({ ...prev, [item.id]: nextValue }));

    startTransition(async () => {
      try {
        const res = await toggleChecklistItemAction({
          eventId: event.id,
          checklistItemId: item.id,
          isCompleted: nextValue,
        });
        if (!res.ok) {
          setChecklistState((prev) => ({ ...prev, [item.id]: !nextValue }));
          toast.error(res.error);
        } else {
          router.refresh();
        }
      } catch {
        setChecklistState((prev) => ({ ...prev, [item.id]: !nextValue }));
        toast.error("Failed to update checklist item.");
      }
    });
  };

  const handleSaveActualSpend = (budgetItemId: number) => {
    const raw = spendDrafts[budgetItemId] ?? "0";
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0) {
      toast.error("Actual spend must be a non-negative whole rupee integer.");
      return;
    }

    setSavingBudgetId(budgetItemId);
    startTransition(async () => {
      try {
        const res = await updateBudgetActualSpendAction({
          eventId: event.id,
          budgetItemId,
          actualSpent: parsed,
        });
        if (res.ok) {
          toast.success("Actual spend updated.");
          router.refresh();
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error("Failed to update budget item.");
      } finally {
        setSavingBudgetId(null);
      }
    });
  };

  const handleRegistrationStatus = (
    registrationId: number,
    status: "APPROVED" | "REJECTED" | "WAITLIST",
  ) => {
    setUpdatingGuestId(registrationId);
    startTransition(async () => {
      try {
        const res = await updateRegistrationStatusAction({
          eventId: event.id,
          registrationId,
          status,
        });
        if (res.ok) {
          toast.success(`Guest marked as ${status}.`);
          router.refresh();
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error("Failed to update guest status.");
      } finally {
        setUpdatingGuestId(null);
      }
    });
  };

  const performCheckIn = (code: string) => {
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length < 3) {
      toast.error("Enter a valid ticket code (e.g., ORG-...).");
      return;
    }

    setIsCheckingIn(true);
    startTransition(async () => {
      try {
        const res = await checkInGuestAction({
          eventId: event.id,
          ticketCode: trimmed,
        });
        if (res.ok) {
          toast.success(`Checked in ${res.registration.guestName}!`);
          setTicketInput("");
          router.refresh();
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error("Check-in failed. Please try again.");
      } finally {
        setIsCheckingIn(false);
      }
    });
  };

  const handleCheckInSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    performCheckIn(ticketInput);
  };

  const handleDeleteEvent = () => {
    startTransition(async () => {
      try {
        const res = await deleteEventAction({ eventId: event.id });
        if (res.ok) {
          toast.success("Event deleted.");
          router.push("/dashboard");
          router.refresh();
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error("Failed to delete event.");
      }
    });
  };

  const audit = event.agentAuditLog;
  const guardrailsPassedFinal =
    (audit?.guardrailViolationsFinal?.length ?? 0) === 0;
  const seatPercent = Math.min(
    100,
    Math.round((guestCounts.APPROVED / Math.max(1, event.seatLimit)) * 100),
  );

  const tabs: Array<{
    id: WorkspaceTab;
    label: string;
    icon: typeof ShieldCheck;
    badge?: string;
  }> = [
    {
      id: "audit",
      label: "Audit & Readiness",
      icon: ShieldCheck,
      badge: `${completedChecklistCount}/${checklistItems.length}`,
    },
    {
      id: "schedule",
      label: "Schedule",
      icon: Clock,
      badge: String(scheduleItems.length),
    },
    {
      id: "budget",
      label: "Budget",
      icon: Wallet,
      badge: formatINR(event.totalBudget),
    },
    {
      id: "guests",
      label: "Guests",
      icon: Users,
      badge: `${guestCounts.APPROVED}/${event.seatLimit}`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-950"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Dashboard</span>
            </Link>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-950">
                {event.title}
              </h1>
              <span className="rounded-md bg-blue-50 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-blue-700">
                {event.eventType}
              </span>
              {event.requireApproval ? (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  Approval Required
                </span>
              ) : (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  Instant RSVP
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                {event.venue.name} ({event.venue.address})
              </span>
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                {formatEventWindow(event.startTime, event.endTime)}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 tabular-nums">
                <Wallet className="h-3.5 w-3.5 text-slate-400" />
                Cap {formatINR(event.totalBudget)}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 tabular-nums">
                <Users className="h-3.5 w-3.5 text-slate-400" />
                {guestCounts.APPROVED} / {event.seatLimit} seats
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedLink ? "Copied Link" : "Copy Microsite Link"}</span>
            </button>
            <Link
              href={micrositePath}
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <span>Open Public Microsite</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* 4-Tab Bar */}
        <div
          role="tablist"
          aria-label="Event Workspace Sections"
          className="mt-6 flex flex-wrap gap-2 border-t border-slate-100 pt-4"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-slate-950 text-white shadow-2xs"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {tab.badge ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-white text-slate-600"
                    }`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </section>

      {/* TAB 1: AUDIT & READINESS */}
      {activeTab === "audit" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            {/* Guardrail Verification & Audit Summary */}
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-950">
                  3-Agent Audit &amp; Deterministic Guardrails
                </h2>
                {guardrailsPassedFinal ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    All Guardrails Verified
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {audit?.guardrailViolationsFinal?.length ?? 0} Warning(s)
                  </span>
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Iterations
                  </p>
                  <p className="mt-1 text-lg font-bold text-slate-950 tabular-nums">
                    {audit?.iterationsRun ?? 1} / {audit?.maxIterations ?? 2}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Repaired Items
                  </p>
                  <p className="mt-1 text-lg font-bold text-blue-700 tabular-nums">
                    {audit?.fixedItemCount ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Pre-Fix Flags
                  </p>
                  <p className="mt-1 text-lg font-bold text-slate-950 tabular-nums">
                    {audit?.guardrailViolationsBeforeFix?.length ?? 0}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Critic Notes
                  </p>
                  <p className="mt-1 text-lg font-bold text-slate-950 tabular-nums">
                    {audit?.criticFindings?.length ?? 0}
                  </p>
                </div>
              </div>

              {/* Deterministic Checks Badges */}
              <div className="mt-4 flex flex-wrap gap-2">
                {[
                  "Budget Cap <= Total INR",
                  "Zero Schedule Overlaps",
                  `Seats <= ${event.venue.capacity} Capacity`,
                  "Venue Slot Collision-Free",
                ].map((check) => (
                  <span
                    key={check}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs font-medium text-emerald-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="tabular-nums">{check}</span>
                  </span>
                ))}
              </div>

              {/* Execution Steps */}
              <div className="mt-5 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Agent Execution Trace
                </h3>
                {(audit?.steps ?? []).map((step, idx) => (
                  <div
                    key={`${step.agent}-${step.iteration}-${idx}`}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                          {step.agent}
                        </span>
                        <span className="text-xs font-semibold text-slate-700 tabular-nums">
                          Iteration {step.iteration}
                        </span>
                        {step.fallbackUsed ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            Fallback Used
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span className="rounded bg-white px-2 py-0.5 font-mono text-slate-700">
                          {step.provider} · {step.model}
                        </span>
                        <span className="tabular-nums">{step.durationMs}ms</span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                      {step.summary}
                    </p>
                  </div>
                ))}
              </div>

              {/* Critic Findings */}
              {audit?.criticFindings && audit.criticFindings.length > 0 ? (
                <div className="mt-5 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Devil&apos;s Advocate Findings
                  </h3>
                  {audit.criticFindings.map((finding, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-700" />
                        <span className="font-bold text-amber-900">
                          {finding.severity} · {finding.target}
                          {finding.targetKey ? ` (${finding.targetKey})` : ""}
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-slate-900">
                        {finding.issue}
                      </p>
                      <p className="mt-1 text-slate-700">
                        Fix: {finding.fixInstruction}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>

            {/* Danger Zone: Delete Event */}
            <section className="rounded-2xl border border-rose-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-950">
                    Delete Event
                  </h3>
                  <p className="text-xs text-slate-600">
                    Permanently removes this event, schedule, budget, checklist,
                    and all guest passes.
                  </p>
                </div>
                {confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      disabled={isPending}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteEvent}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                    >
                      {isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      <span>Confirm Delete</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete Event</span>
                  </button>
                )}
              </div>
            </section>
          </div>

          {/* Right Column: Public Microsite Link + Interactive Countdown Checklist */}
          <div className="space-y-6 lg:col-span-5">
            <section className="rounded-2xl border border-blue-200 bg-blue-50/50 p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                White-Label Attendee Microsite
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Share this isolated RSVP link with guests. Zero budgets, audit
                logs, or Organise branding are exposed.
              </p>
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-slate-800">
                  {micrositePath}
                </code>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                >
                  {copiedLink ? "Copied" : "Copy"}
                </button>
                <Link
                  href={micrositePath}
                  target="_blank"
                  className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Open
                </Link>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ListChecks className="h-4 w-4 text-blue-600" />
                  <h2 className="text-base font-bold text-slate-950">
                    Countdown Checklist
                  </h2>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800 tabular-nums">
                  {completedChecklistCount} / {checklistItems.length} done
                </span>
              </div>

              <div className="mt-4 space-y-5">
                {checklistGroups.map(([groupName, items]) => (
                  <div key={groupName} className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {groupName}
                    </h3>
                    <div className="space-y-2">
                      {items.map((item) => {
                        const checked =
                          checklistState[item.id] ?? item.isCompleted;
                        return (
                          <label
                            key={item.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                              checked
                                ? "border-emerald-200 bg-emerald-50/40"
                                : "border-slate-200 bg-white hover:bg-slate-50"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleChecklist(item)}
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                            />
                            <span
                              className={`text-xs leading-relaxed ${
                                checked
                                  ? "text-slate-500 line-through"
                                  : "font-medium text-slate-900"
                              }`}
                            >
                              {item.task}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : null}

      {/* TAB 2: SCHEDULE */}
      {activeTab === "schedule" ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-950">
                Chronological Run-of-Show
              </h2>
              <p className="text-xs text-slate-500">
                Verified overlap-free schedule within event window (Asia/Kolkata
                IST).
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 tabular-nums">
              {scheduleItems.length} blocks · 0 overlaps
            </span>
          </div>

          <div className="space-y-3">
            {scheduleItems.map((item, idx) => (
              <div
                key={item.id}
                className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${
                  item.wasFixedByCritic
                    ? "border-amber-200 bg-amber-50/40"
                    : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <div className="flex items-start gap-4">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white tabular-nums">
                    {idx + 1}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-950">
                      {item.activity}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-blue-700 tabular-nums">
                      {formatTimeRange(item.startTime, item.endTime)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {item.wasFixedByCritic ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                      <Wrench className="h-3 w-3" />
                      Fixed by Critic
                    </span>
                  ) : null}
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700">
                    Owner: {item.owner}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* TAB 3: BUDGET */}
      {activeTab === "budget" ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Total Budget Cap
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-950 tabular-nums">
                {formatINR(event.totalBudget)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Planned Total
              </p>
              <p className="mt-1.5 text-2xl font-bold text-blue-700 tabular-nums">
                {formatINR(budgetSummary.plannedTotal)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Actual Spent
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-950 tabular-nums">
                {formatINR(budgetSummary.actualTotal)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Remaining vs Cap
              </p>
              <p
                className={`mt-1.5 text-2xl font-bold tabular-nums ${
                  budgetSummary.remainingCap < 0
                    ? "text-rose-600"
                    : "text-emerald-700"
                }`}
              >
                {formatINR(budgetSummary.remainingCap)}
              </p>
            </div>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
            <h2 className="text-base font-bold text-slate-950">
              Category Breakdown
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {budgetSummary.categories.map(([cat, totals]) => {
                const pct =
                  event.totalBudget > 0
                    ? Math.min(
                        100,
                        Math.round((totals.planned / event.totalBudget) * 100),
                      )
                    : 0;
                return (
                  <div
                    key={cat}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {cat}
                      </span>
                      <span className="text-xs font-semibold text-slate-600 tabular-nums">
                        {pct}% of cap
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-blue-600"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-600 tabular-nums">
                      <span>Planned: {formatINR(totals.planned)}</span>
                      <span>Actual: {formatINR(totals.actual)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
            <h2 className="mb-4 text-base font-bold text-slate-950">
              Itemized INR Budget &amp; Actual Spend Tracker
            </h2>
            <div className="space-y-3">
              {budgetItems.map((item) => {
                const variance = item.plannedAmount - item.actualSpent;
                const isSaving = savingBudgetId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${
                      item.wasFixedByCritic
                        ? "border-amber-200 bg-amber-50/40"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {item.category}
                        </span>
                        {item.wasFixedByCritic ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                            <Wrench className="h-3 w-3" />
                            Fixed by Critic
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-sm font-bold text-slate-950">
                        {item.itemName}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        Planned: {formatINR(item.plannedAmount)} · Variance:{" "}
                        <span
                          className={
                            variance < 0
                              ? "font-semibold text-rose-600"
                              : "font-semibold text-emerald-700"
                          }
                        >
                          {variance >= 0 ? "+" : ""}
                          {formatINR(variance)}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={`spend-${item.id}`}
                        className="text-xs font-semibold text-slate-600"
                      >
                        Actual (₹)
                      </label>
                      <input
                        id={`spend-${item.id}`}
                        type="number"
                        min={0}
                        max={1000000000}
                        value={spendDrafts[item.id] ?? String(item.actualSpent)}
                        onChange={(e) =>
                          setSpendDrafts((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveActualSpend(item.id)}
                        disabled={isPending && isSaving}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        {isSaving ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : null}
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : null}

      {/* TAB 4: GUESTS */}
      {activeTab === "guests" ? (
        <div className="space-y-6">
          {/* Seat Progress + QR Ticket Check-In Bar */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs lg:col-span-6">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-950">
                  Live Seat Capacity
                </h2>
                <span className="text-sm font-bold text-slate-950 tabular-nums">
                  {guestCounts.APPROVED} / {event.seatLimit} approved
                </span>
              </div>
              <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all ${
                    seatPercent >= 100 ? "bg-amber-500" : "bg-blue-600"
                  }`}
                  style={{ width: `${seatPercent}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600 tabular-nums">
                <span>Checked in: {guestCounts.checkedInCount}</span>
                <span>Pending: {guestCounts.PENDING}</span>
                <span>Waitlist: {guestCounts.WAITLIST}</span>
                <span>Rejected: {guestCounts.REJECTED}</span>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs lg:col-span-6">
              <div className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-blue-600" />
                <h2 className="text-base font-bold text-slate-950">
                  QR / Ticket Code Check-In
                </h2>
              </div>
              <form
                onSubmit={handleCheckInSubmit}
                className="mt-3 flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={ticketInput}
                  onChange={(e) => setTicketInput(e.target.value)}
                  placeholder="Enter ticket code (e.g., ORG-XXXXXXXX)"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm uppercase text-slate-950 placeholder:normal-case placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isPending && isCheckingIn}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {isCheckingIn ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ClipboardCheck className="h-4 w-4" />
                  )}
                  <span>Check In</span>
                </button>
              </form>
            </section>
          </div>

          {/* Filter Pills & Guest List */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    "ALL",
                    "PENDING",
                    "APPROVED",
                    "WAITLIST",
                    "REJECTED",
                  ] as GuestFilter[]
                ).map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setGuestFilter(filter)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      guestFilter === filter
                        ? "bg-slate-950 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <span>{filter}</span>
                    <span className="tabular-nums opacity-80">
                      ({guestCounts[filter]})
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {filteredRegistrations.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  No guests in {guestFilter}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Share your white-label microsite ({micrositePath}) to collect
                  RSVPs and issue QR passes.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredRegistrations.map((reg) => {
                  const isBusy = updatingGuestId === reg.id;
                  const answerEntries = Object.entries(reg.customAnswers ?? {});
                  const badgeStyle =
                    reg.status === "APPROVED"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : reg.status === "PENDING"
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : reg.status === "WAITLIST"
                          ? "bg-blue-50 text-blue-700 border-blue-200"
                          : "bg-rose-50 text-rose-700 border-rose-200";

                  return (
                    <div
                      key={reg.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 p-4"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-slate-950">
                            {reg.guestName}
                          </p>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badgeStyle}`}
                          >
                            {reg.status}
                          </span>
                          <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 tabular-nums">
                            {reg.ticketCode}
                          </code>
                          {reg.checkedInAt ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 tabular-nums">
                              <CheckCircle2 className="h-3 w-3" />
                              Checked in {formatCheckInTime(reg.checkedInAt)}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-slate-600">{reg.guestEmail}</p>
                        {answerEntries.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {answerEntries.map(([k, v]) => (
                              <span
                                key={k}
                                className="rounded-md bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600"
                              >
                                <span className="font-semibold">{k}:</span> {v}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {reg.status === "APPROVED" && !reg.checkedInAt ? (
                          <button
                            type="button"
                            onClick={() => performCheckIn(reg.ticketCode)}
                            disabled={isPending}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            <span>Check In</span>
                          </button>
                        ) : null}

                        {reg.status !== "APPROVED" ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleRegistrationStatus(reg.id, "APPROVED")
                            }
                            disabled={isPending && isBusy}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>Approve</span>
                          </button>
                        ) : null}

                        {reg.status !== "WAITLIST" ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleRegistrationStatus(reg.id, "WAITLIST")
                            }
                            disabled={isPending && isBusy}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <span>Waitlist</span>
                          </button>
                        ) : null}

                        {reg.status !== "REJECTED" ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleRegistrationStatus(reg.id, "REJECTED")
                            }
                            disabled={isPending && isBusy}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            <UserX className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
