"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  addBudgetItemAction,
  addChecklistItemAction,
  addScheduleItemAction,
  checkInGuestAction,
  deleteEventAction,
  deleteScheduleItemAction,
  toggleChecklistItemAction,
  updateBudgetActualSpendAction,
  updateRegistrationStatusAction,
} from "@/actions/events";
import { formatEventWindow, formatINR } from "@/lib/format";
import { BudgetTab } from "./workspace/budget-tab";
import { GuestsTab } from "./workspace/guests-tab";
import { OverviewTab } from "./workspace/overview-tab";
import { ScheduleTab } from "./workspace/schedule-tab";
import type {
  GuestFilter,
  WorkspaceBudgetItem,
  WorkspaceChecklistItem,
  WorkspaceEventData,
  WorkspaceRegistrationItem,
  WorkspaceScheduleItem,
  WorkspaceTab,
} from "./workspace/types";

export type {
  WorkspaceBudgetItem,
  WorkspaceChecklistItem,
  WorkspaceEventData,
  WorkspaceRegistrationItem,
  WorkspaceScheduleItem,
};

interface EventWorkspaceProps {
  event: WorkspaceEventData;
  scheduleItems: WorkspaceScheduleItem[];
  budgetItems: WorkspaceBudgetItem[];
  checklistItems: WorkspaceChecklistItem[];
  registrations: WorkspaceRegistrationItem[];
}

function formatCheckInTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Checked in";
  const time = new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Kolkata",
  }).format(dt);
  return `${time} IST`;
}

export function EventWorkspace({
  event,
  scheduleItems,
  budgetItems,
  checklistItems,
  registrations,
}: EventWorkspaceProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("audit");

  const [checklistState, setChecklistState] = useState<
    Record<number, boolean>
  >(() =>
    Object.fromEntries(checklistItems.map((c) => [c.id, c.isCompleted])),
  );

  const [spendDrafts, setSpendDrafts] = useState<Record<number, string>>(() =>
    Object.fromEntries(budgetItems.map((b) => [b.id, String(b.actualSpent)])),
  );
  const [savingBudgetId, setSavingBudgetId] = useState<number | null>(null);

  const [guestFilter, setGuestFilter] = useState<GuestFilter>("ALL");
  const [ticketInput, setTicketInput] = useState("");
  const [updatingGuestId, setUpdatingGuestId] = useState<number | null>(null);
  const [isCheckingIn, setIsCheckingIn] = useState(false);

  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<number | null>(null);

  const micrositePath = `/e/${event.slug}`;

  const handleCopyLink = async () => {
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${micrositePath}`
        : micrositePath;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      toast.success("Public microsite URL copied");
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  };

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
    () => checklistItems.filter((item) => checklistState[item.id]).length,
    [checklistItems, checklistState],
  );

  const budgetSummary = useMemo(() => {
    const plannedTotal = budgetItems.reduce((sum, i) => sum + i.plannedAmount, 0);
    const actualTotal = budgetItems.reduce((sum, i) => sum + i.actualSpent, 0);
    const byCategory = new Map<string, { planned: number; actual: number }>();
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
      remainingCap: event.totalBudget - plannedTotal,
      categories: Array.from(byCategory.entries()),
    };
  }, [budgetItems, event.totalBudget]);

  const guestCounts = useMemo(() => {
    const counts = {
      ALL: registrations.length,
      PENDING: 0,
      APPROVED: 0,
      WAITLIST: 0,
      REJECTED: 0,
      checkedInCount: 0,
    };
    for (const reg of registrations) {
      counts[reg.status] += 1;
      if (reg.checkedInAt) counts.checkedInCount += 1;
    }
    return counts;
  }, [registrations]);

  const filteredRegistrations = useMemo(() => {
    if (guestFilter === "ALL") return registrations;
    return registrations.filter((r) => r.status === guestFilter);
  }, [registrations, guestFilter]);

  const handleToggleChecklist = (item: WorkspaceChecklistItem) => {
    const nextValue = !checklistState[item.id];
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

  const handleAddChecklistTask = (input: {
    task: string;
    timelineGroup: string;
  }): Promise<boolean> =>
    new Promise((resolve) => {
      startTransition(async () => {
        const res = await addChecklistItemAction({
          eventId: event.id,
          task: input.task,
          timelineGroup: input.timelineGroup,
        });
        if (res.ok) {
          toast.success("Task added to checklist");
          router.refresh();
          resolve(true);
        } else {
          toast.error(res.error);
          resolve(false);
        }
      });
    });

  const handleAddSession = (input: {
    activity: string;
    owner: string;
    startTimeLocal: string;
    endTimeLocal: string;
  }): Promise<boolean> =>
    new Promise((resolve) => {
      startTransition(async () => {
        const res = await addScheduleItemAction({
          eventId: event.id,
          activity: input.activity,
          owner: input.owner,
          startTime: new Date(input.startTimeLocal).toISOString(),
          endTime: new Date(input.endTimeLocal).toISOString(),
        });
        if (res.ok) {
          toast.success("Session added to timeline");
          router.refresh();
          resolve(true);
        } else {
          toast.error(res.error);
          resolve(false);
        }
      });
    });

  const handleDeleteSession = (scheduleItemId: number) => {
    setDeletingSessionId(scheduleItemId);
    startTransition(async () => {
      const res = await deleteScheduleItemAction({
        eventId: event.id,
        scheduleItemId,
      });
      if (res.ok) {
        toast.success("Session removed");
        router.refresh();
      } else {
        toast.error(res.error);
      }
      setDeletingSessionId(null);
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
          toast.success("Actual spend updated");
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

  const handleAddBudgetItem = (input: {
    category: string;
    itemName: string;
    plannedAmountRaw: string;
  }): Promise<boolean> =>
    new Promise((resolve) => {
      const plannedAmount = Number(input.plannedAmountRaw);
      if (!Number.isInteger(plannedAmount) || plannedAmount < 0) {
        toast.error("Planned amount must be a whole rupee integer.");
        resolve(false);
        return;
      }
      startTransition(async () => {
        const res = await addBudgetItemAction({
          eventId: event.id,
          category: input.category,
          itemName: input.itemName,
          plannedAmount,
        });
        if (res.ok) {
          toast.success("Budget item added");
          router.refresh();
          resolve(true);
        } else {
          toast.error(res.error);
          resolve(false);
        }
      });
    });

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
          toast.success(`Guest marked as ${status}`);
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
      toast.error("Enter a valid ticket code (e.g. ORG-...).");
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
          toast.success(`Checked in ${res.registration.guestName}`);
          setTicketInput("");
          router.refresh();
        } else {
          toast.error(res.error);
        }
      } catch {
        toast.error("Check-in failed.");
      } finally {
        setIsCheckingIn(false);
      }
    });
  };

  const handleExportGuestsCsv = () => {
    const header = ["Name", "Email", "Status", "Ticket Code", "Checked In At"];
    const rows = registrations.map((r) => [
      r.guestName,
      r.guestEmail,
      r.status,
      r.ticketCode,
      r.checkedInAt ?? "",
    ]);
    const csv = [header, ...rows]
      .map((cols) =>
        cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","),
      )
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${event.slug}-guests.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Guest list exported");
  };

  const handleDeleteEvent = () => {
    startTransition(async () => {
      try {
        const res = await deleteEventAction({ eventId: event.id });
        if (res.ok) {
          toast.success("Event deleted");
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

  const seatPercent =
    event.seatLimit > 0
      ? Math.min(100, Math.round((guestCounts.APPROVED / event.seatLimit) * 100))
      : 0;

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
      badge: `${scheduleItems.length}`,
    },
    {
      id: "budget",
      label: "Budget",
      icon: Wallet,
      badge: formatINR(budgetSummary.plannedTotal),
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
      <section className="stock p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to events</span>
            </Link>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-semibold text-ink">
                {event.title}
              </h1>
              <span className="rounded-[var(--radius-input)] border border-rule bg-paper-2 px-2.5 py-0.5 text-xs font-medium capitalize text-ink-2">
                {event.eventType}
              </span>
              {event.requireApproval ? (
                <span className="coral-seal text-xs">Approval required</span>
              ) : (
                <span className="inline-flex items-center rounded-[var(--radius-input)] border border-success/30 bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success">
                  Instant pass
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink-2">
                <MapPin className="h-3.5 w-3.5 text-muted" />
                {event.venue.name} ({event.venue.address})
              </span>
              <span className="fig inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-muted" />
                {formatEventWindow(event.startTime, event.endTime)}
              </span>
              <span className="fig inline-flex items-center gap-1.5 font-medium text-ink">
                <Wallet className="h-3.5 w-3.5 text-muted" />
                Cap {formatINR(event.totalBudget)}
              </span>
              <span className="fig inline-flex items-center gap-1.5 font-medium text-ink">
                <Users className="h-3.5 w-3.5 text-muted" />
                {guestCounts.APPROVED} / {event.seatLimit} seats
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLink}
              className="btn-card min-h-10 px-3.5 text-xs"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-success" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedLink ? "Copied link" : "Copy guest link"}</span>
            </button>
            <Link
              href={micrositePath}
              target="_blank"
              className="btn-ink min-h-10 px-3.5 text-xs"
            >
              <span>Open guest page</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Event Workspace Sections"
          className="press-groove mt-6 flex flex-wrap gap-1.5"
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
                className={`inline-flex min-h-10 items-center gap-2 rounded-[var(--radius-stock)] px-3.5 text-xs font-medium transition-colors duration-[var(--dur-micro)] ${
                  active
                    ? "bg-cotton text-ink shadow-[var(--shadow-card)]"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {tab.badge ? (
                  <span
                    className={`fig rounded-[var(--radius-input)] px-1.5 py-0.5 text-xs ${
                      active ? "bg-paper-2 text-ink" : "bg-cotton/70 text-muted"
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

      {activeTab === "audit" ? (
        <OverviewTab
          event={event}
          micrositePath={micrositePath}
          copiedLink={copiedLink}
          onCopyLink={handleCopyLink}
          checklistItems={checklistItems}
          checklistGroups={checklistGroups}
          checklistState={checklistState}
          completedChecklistCount={completedChecklistCount}
          onToggleChecklist={handleToggleChecklist}
          onAddChecklistTask={handleAddChecklistTask}
          confirmDelete={confirmDelete}
          onSetConfirmDelete={setConfirmDelete}
          onDeleteEvent={handleDeleteEvent}
          isPending={isPending}
        />
      ) : null}

      {activeTab === "schedule" ? (
        <ScheduleTab
          scheduleItems={scheduleItems}
          defaultStartLocal={event.startTime.slice(0, 16)}
          defaultEndLocal={event.endTime.slice(0, 16)}
          isPending={isPending}
          onAddSession={handleAddSession}
          onDeleteSession={handleDeleteSession}
          deletingSessionId={deletingSessionId}
        />
      ) : null}

      {activeTab === "budget" ? (
        <BudgetTab
          totalBudget={event.totalBudget}
          budgetItems={budgetItems}
          budgetSummary={budgetSummary}
          spendDrafts={spendDrafts}
          onSpendDraftChange={(id, val) =>
            setSpendDrafts((prev) => ({ ...prev, [id]: val }))
          }
          onSaveActualSpend={handleSaveActualSpend}
          savingBudgetId={savingBudgetId}
          isPending={isPending}
          onAddBudgetItem={handleAddBudgetItem}
        />
      ) : null}

      {activeTab === "guests" ? (
        <GuestsTab
          seatLimit={event.seatLimit}
          seatPercent={seatPercent}
          micrositePath={micrositePath}
          registrations={registrations}
          filteredRegistrations={filteredRegistrations}
          guestCounts={guestCounts}
          guestFilter={guestFilter}
          onGuestFilterChange={setGuestFilter}
          ticketInput={ticketInput}
          onTicketInputChange={setTicketInput}
          onCheckInSubmit={(e) => {
            e.preventDefault();
            performCheckIn(ticketInput);
          }}
          onPerformCheckIn={performCheckIn}
          onUpdateStatus={handleRegistrationStatus}
          onExportCsv={handleExportGuestsCsv}
          updatingGuestId={updatingGuestId}
          isCheckingIn={isCheckingIn}
          isPending={isPending}
          formatCheckInTime={formatCheckInTime}
        />
      ) : null}
    </div>
  );
}
