"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileCheck2,
  Loader2,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { formatINR } from "@/lib/format";
import {
  DEMO_EVENT_PRESETS,
  getPresetTimeWindow,
  type DemoEventPreset,
} from "@/lib/presets";
import type {
  AgentAuditLog,
  EventType,
  SSEEvent,
  SSEStageAgent,
  SSEStageEvent,
} from "@/lib/schemas";

export interface DashboardVenueOption {
  id: number;
  name: string;
  address: string;
  capacity: number;
  amenities: string[];
}

interface WarRoomCreatorProps {
  venues: DashboardVenueOption[];
  defaultOpen?: boolean;
}

type StageCardState = {
  agent: SSEStageAgent;
  label: string;
  subtitle: string;
  status: "idle" | "running" | "done" | "warning";
  iteration: number;
  message: string;
  details?: string[];
};

const INITIAL_STAGES: Record<SSEStageAgent, StageCardState> = {
  mastermind: {
    agent: "mastermind",
    label: "1. Brief & constraints",
    subtitle: "Capacity & budget review",
    status: "idle",
    iteration: 1,
    message: "Reviews your brief, budget ceiling, and venue constraints.",
  },
  workhorse: {
    agent: "workhorse",
    label: "2. Schedule & budget",
    subtitle: "Run-of-show, INR ledger & microsite",
    status: "idle",
    iteration: 1,
    message: "Drafts the schedule, itemized costs, prep checklist, and guest page.",
  },
  guardrails: {
    agent: "guardrails",
    label: "3. Conflict & math check",
    subtitle: "Budget cap, timings & venue availability",
    status: "idle",
    iteration: 1,
    message: "Verifies zero budget overruns, no overlapping sessions, and seat limits.",
  },
  critic: {
    agent: "critic",
    label: "4. Operations review",
    subtitle: "Setup buffers, catering & contingency",
    status: "idle",
    iteration: 1,
    message: "Checks turnaround buffers, per-head estimates, and reserve budget.",
  },
  persisting: {
    agent: "persisting",
    label: "5. Publishing workspace",
    subtitle: "Event workspace & guest page",
    status: "idle",
    iteration: 1,
    message: "Saves your plan and activates the public registration link.",
  },
};

function toDatetimeLocalValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getDefaultWindowStrings(): { start: string; end: string } {
  const start = new Date();
  start.setDate(start.getDate() + 5);
  start.setHours(10, 0, 0, 0);
  const end = new Date(start.getTime() + 6 * 60 * 60 * 1000);
  return {
    start: toDatetimeLocalValue(start.toISOString()),
    end: toDatetimeLocalValue(end.toISOString()),
  };
}

function extractStageDetails(event: SSEStageEvent): string[] {
  const payload = event.payload;
  if (!payload || typeof payload !== "object") {
    return [];
  }
  const record = payload as Record<string, unknown>;
  const details: string[] = [];

  if (typeof record.summary === "string") {
    details.push(record.summary);
  }
  if (Array.isArray(record.recommendedModuleKeys)) {
    details.push(
      `Guest page sections: ${(record.recommendedModuleKeys as unknown[]).map(String).join(", ")}`,
    );
  }
  if (
    typeof record.scheduleCount === "number" &&
    typeof record.budgetCount === "number"
  ) {
    details.push(
      `Prepared ${record.scheduleCount} schedule blocks, ${record.budgetCount} budget items, ${String(record.checklistCount ?? 0)} prep tasks`,
    );
  }
  if (Array.isArray(record.violations) && record.violations.length > 0) {
    for (const v of record.violations.slice(0, 3)) {
      if (v && typeof v === "object" && "message" in v) {
        details.push(String((v as { message: unknown }).message));
      }
    }
  }
  if (Array.isArray(record.riskFindings) && record.riskFindings.length > 0) {
    for (const f of record.riskFindings.slice(0, 3)) {
      if (f && typeof f === "object" && "issue" in f) {
        details.push(String((f as { issue: unknown }).issue));
      }
    }
  }
  if (record.revisionRequested === true) {
    details.unshift("Refining flagged schedule or budget items.");
  }
  if (record.repaired === true) {
    details.unshift("Automatic balance adjustment applied.");
  }
  return details;
}

export function WarRoomCreator({
  venues,
  defaultOpen = false,
}: WarRoomCreatorProps) {
  const router = useRouter();
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isOpen, setIsOpen] = useState(defaultOpen);

  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [venueId, setVenueId] = useState<number>(venues[0]?.id ?? 0);
  const [title, setTitle] = useState("");
  const [eventType, setEventType] = useState<EventType>("hackathon");
  const [startTimeLocal, setStartTimeLocal] = useState("");
  const [endTimeLocal, setEndTimeLocal] = useState("");
  const [totalBudget, setTotalBudget] = useState<number>(50000);
  const [seatLimit, setSeatLimit] = useState<number>(
    Math.min(80, venues[0]?.capacity ?? 80),
  );
  const [requireApproval, setRequireApproval] = useState<boolean>(false);
  const [prompt, setPrompt] = useState("");

  const [isRunning, setIsRunning] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [stages, setStages] =
    useState<Record<SSEStageAgent, StageCardState>>(INITIAL_STAGES);
  const [repairEvents, setRepairEvents] = useState<string[]>([]);
  const [usedOfflineFallback, setUsedOfflineFallback] = useState(false);
  const [completedResult, setCompletedResult] = useState<{
    eventId: number;
    slug: string;
    auditSummary: AgentAuditLog;
  } | null>(null);

  useEffect(() => {
    const defaults = getDefaultWindowStrings();
    setStartTimeLocal((prev) => prev || defaults.start);
    setEndTimeLocal((prev) => prev || defaults.end);
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const selectedVenue = useMemo(
    () => venues.find((v) => v.id === venueId) ?? venues[0] ?? null,
    [venues, venueId],
  );

  const applyPreset = (preset: DemoEventPreset) => {
    setActivePresetId(preset.id);
    setTitle(preset.title);
    setEventType(preset.eventType);
    setTotalBudget(preset.totalBudget);
    setRequireApproval(preset.requireApproval);
    setPrompt(preset.prompt);

    const { startTime, endTime } = getPresetTimeWindow(preset);
    setStartTimeLocal(toDatetimeLocalValue(startTime));
    setEndTimeLocal(toDatetimeLocalValue(endTime));

    const matchedVenue =
      venues.find((v) =>
        v.name.toLowerCase().includes(preset.recommendedVenueHint.toLowerCase()),
      ) ??
      venues.find((v) => v.capacity >= preset.seatLimit) ??
      venues[0];

    if (matchedVenue) {
      setVenueId(matchedVenue.id);
      setSeatLimit(Math.min(preset.seatLimit, matchedVenue.capacity));
    } else {
      setSeatLimit(preset.seatLimit);
    }

    setStreamError(null);
    setIsOpen(true);
    toast.success(`Loaded "${preset.label}" template`);
  };

  const resetPlanner = () => {
    setStages(INITIAL_STAGES);
    setRepairEvents([]);
    setUsedOfflineFallback(false);
    setStreamError(null);
    setCompletedResult(null);
  };

  const handleLaunch = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isRunning) return;

    if (!selectedVenue) {
      toast.error("Please add a venue before generating an event plan.");
      return;
    }

    const startIso = startTimeLocal ? new Date(startTimeLocal).toISOString() : "";
    const endIso = endTimeLocal ? new Date(endTimeLocal).toISOString() : "";

    if (!startIso || !endIso || Date.parse(endIso) <= Date.parse(startIso)) {
      const msg = "End date and time must be after start date and time.";
      setStreamError(msg);
      toast.error(msg);
      return;
    }

    if (prompt.trim().length < 10) {
      const msg = "Please describe your event in at least 10 characters.";
      setStreamError(msg);
      toast.error(msg);
      return;
    }

    resetPlanner();
    setIsRunning(true);

    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          venueId: selectedVenue.id,
          title: title.trim() || undefined,
          eventType,
          startTime: startIso,
          endTime: endIso,
          totalBudget: Number(totalBudget),
          seatLimit: Number(seatLimit),
          requireApproval,
        }),
      });

      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok || !contentType.includes("text/event-stream")) {
        let errorMessage = `Request failed (${response.status})`;
        try {
          const errJson = (await response.json()) as { error?: string };
          if (errJson?.error) {
            errorMessage = errJson.error;
          }
        } catch {
          // ignore non-JSON body
        }
        setStreamError(errorMessage);
        toast.error(errorMessage);
        setIsRunning(false);
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error("Streaming response body is unavailable.");
      }

      const decoder = new TextDecoder();
      let buffer = "";

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) return;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) return;

        let parsedEvent: SSEEvent;
        try {
          parsedEvent = JSON.parse(jsonStr) as SSEEvent;
        } catch {
          return;
        }

        if (parsedEvent.type === "stage") {
          if (parsedEvent.provider === "deterministic-fallback") {
            setUsedOfflineFallback(true);
          }
          const details = extractStageDetails(parsedEvent);
          setStages((prev) => ({
            ...prev,
            [parsedEvent.agent]: {
              ...prev[parsedEvent.agent],
              status: parsedEvent.status,
              iteration: parsedEvent.iteration,
              message: parsedEvent.message,
              details: details.length > 0 ? details : prev[parsedEvent.agent].details,
            },
          }));

          if (
            parsedEvent.iteration === 2 ||
            parsedEvent.status === "warning"
          ) {
            setRepairEvents((prev) => {
              const entry = parsedEvent.message;
              return prev.includes(entry) ? prev : [...prev, entry];
            });
          }
        } else if (parsedEvent.type === "error") {
          setStreamError(parsedEvent.message);
          toast.error(parsedEvent.message);
        } else if (parsedEvent.type === "complete") {
          setCompletedResult({
            eventId: parsedEvent.eventId,
            slug: parsedEvent.slug,
            auditSummary: parsedEvent.auditSummary,
          });
          toast.success("Event plan verified and saved.");
          router.refresh();
          redirectTimerRef.current = setTimeout(() => {
            router.push(`/events/${parsedEvent.eventId}`);
          }, 900);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          processLine(line);
        }
      }

      if (buffer.trim().length > 0) {
        processLine(buffer);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to generate event plan.";
      setStreamError(msg);
      toast.error(msg);
    } finally {
      setIsRunning(false);
    }
  };

  const stageOrder: SSEStageAgent[] = [
    "mastermind",
    "workhorse",
    "guardrails",
    "critic",
    "persisting",
  ];

  const getStageIcon = (agent: SSEStageAgent) => {
    switch (agent) {
      case "mastermind":
        return Sparkles;
      case "workhorse":
        return CalendarClock;
      case "guardrails":
        return ShieldCheck;
      case "critic":
        return ClipboardCheck;
      case "persisting":
        return FileCheck2;
    }
  };

  const hasStarted =
    isRunning ||
    completedResult !== null ||
    streamError !== null ||
    stageOrder.some((k) => stages[k].status !== "idle");

  return (
    <section className="stock overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div>
          <h2 className="font-display text-base font-semibold text-ink">
            Plan a new event
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Generate a verified schedule, INR budget, and guest page from a short brief.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {DEMO_EVENT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={isRunning}
              onClick={() => applyPreset(preset)}
              className={`min-h-8 rounded-[var(--radius-input)] border px-2.5 text-xs font-medium transition-colors duration-[var(--dur-micro)] disabled:opacity-50 ${
                activePresetId === preset.id && isOpen
                  ? "border-ink bg-band-butter text-ink"
                  : "border-rule bg-paper text-ink-2 hover:border-ink"
              }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            className="btn-ink min-h-8 px-3 text-xs"
          >
            {isOpen ? "Hide form" : "New event"}
          </button>
        </div>
      </div>

      {isOpen ? (
        <div
          className={`grid gap-6 border-t border-rule p-5 ${
            hasStarted ? "lg:grid-cols-12" : ""
          }`}
        >
          <form
            onSubmit={handleLaunch}
            className={`space-y-4 ${hasStarted ? "lg:col-span-6" : ""}`}
          >
          {venues.length === 0 ? (
            <div className="rounded-[var(--radius-input)] border border-accent/50 bg-paper-2 p-4 text-sm text-ink">
              <p className="font-semibold">No venues added yet</p>
              <p className="mt-1 text-xs text-muted">
                Add at least one venue with seat capacity before creating an
                event plan.
              </p>
              <Link href="/venues" className="btn-ink mt-3 min-h-9 px-3 text-xs">
                <span>Add a venue</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="creator-venue"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                Venue
              </label>
              <select
                id="creator-venue"
                value={selectedVenue?.id ?? ""}
                disabled={venues.length === 0 || isRunning}
                onChange={(e) => setVenueId(Number(e.target.value))}
                className="field-input"
              >
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} (Cap {v.capacity})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="creator-type"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                Event type
              </label>
              <select
                id="creator-type"
                value={eventType}
                disabled={isRunning}
                onChange={(e) => setEventType(e.target.value as EventType)}
                className="field-input"
              >
                <option value="hackathon">Hackathon</option>
                <option value="party">Party / Celebration</option>
                <option value="workshop">Hands-On Workshop</option>
                <option value="conference">Conference / Summit</option>
                <option value="other">Other Gathering</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="creator-title"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Event title{" "}
              <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="creator-title"
              type="text"
              value={title}
              disabled={isRunning}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Leave blank to auto-generate a title, or enter one"
              className="field-input"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="creator-start"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                Start date &amp; time
              </label>
              <input
                id="creator-start"
                type="datetime-local"
                required
                value={startTimeLocal}
                disabled={isRunning}
                onChange={(e) => setStartTimeLocal(e.target.value)}
                className="field-input fig"
              />
            </div>

            <div>
              <label
                htmlFor="creator-end"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                End date &amp; time
              </label>
              <input
                id="creator-end"
                type="datetime-local"
                required
                value={endTimeLocal}
                disabled={isRunning}
                onChange={(e) => setEndTimeLocal(e.target.value)}
                className="field-input fig"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="creator-budget"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                Budget ceiling (INR)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-medium text-muted">
                  ₹
                </span>
                <input
                  id="creator-budget"
                  type="number"
                  min={0}
                  max={100000000}
                  required
                  value={totalBudget}
                  disabled={isRunning}
                  onChange={(e) => setTotalBudget(Number(e.target.value))}
                  className="field-input fig pl-8"
                />
              </div>
              <p className="fig mt-1 text-xs text-muted">
                Cap: {formatINR(totalBudget)}
              </p>
            </div>

            <div>
              <label
                htmlFor="creator-seats"
                className="mb-1.5 block text-sm font-medium text-ink"
              >
                Seat limit
              </label>
              <input
                id="creator-seats"
                type="number"
                min={1}
                max={100000}
                required
                value={seatLimit}
                disabled={isRunning}
                onChange={(e) => setSeatLimit(Number(e.target.value))}
                className="field-input fig"
              />
              {selectedVenue ? (
                <p
                  className={`fig mt-1 text-xs ${
                    seatLimit > selectedVenue.capacity
                      ? "font-semibold text-error"
                      : "text-muted"
                  }`}
                >
                  Venue capacity: {selectedVenue.capacity} seats
                </p>
              ) : null}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-[var(--radius-input)] border border-rule bg-paper-2/70 px-3.5 py-3">
            <div>
              <p className="text-sm font-medium text-ink">
                Require organizer approval
              </p>
              <p className="text-xs text-muted">
                Hold new RSVPs as pending until approved in the Guests tab.
              </p>
            </div>
            <input
              type="checkbox"
              checked={requireApproval}
              disabled={isRunning}
              onChange={(e) => setRequireApproval(e.target.checked)}
              className="h-4 w-4 rounded border-rule-2 accent-board"
            />
          </label>

          <div>
            <label
              htmlFor="creator-prompt"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              Event brief
            </label>
            <textarea
              id="creator-prompt"
              rows={4}
              required
              minLength={10}
              maxLength={2000}
              value={prompt}
              disabled={isRunning}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe tracks, catering, AV needs, prizes, speaker sessions, or constraints..."
              className="w-full rounded-[var(--radius-input)] border border-rule-2 bg-cotton px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-focus focus:outline-2 focus:outline-focus"
            />
          </div>

          {streamError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[var(--radius-input)] border border-error/30 bg-error/8 p-3.5 text-xs text-error"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">Unable to generate plan</p>
                <p className="mt-0.5">{streamError}</p>
              </div>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={isRunning || venues.length === 0}
            className="btn-ink w-full text-sm"
          >
            {isRunning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Building event plan...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Generate event plan</span>
              </>
            )}
          </button>
        </form>

        {/* Live Planning Progress (shown only once generation starts) */}
        {hasStarted ? (
          <div
            aria-live="polite"
            className="flex flex-col justify-between rounded-[var(--radius-input)] border border-rule bg-paper p-5 lg:col-span-6"
          >
            <div>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    Plan verification progress
                  </h3>
                  <p className="text-xs text-muted">
                    Checking venue, budget, and timing rules in real time
                  </p>
                </div>
                {isRunning ? (
                  <span className="coral-seal text-xs">In progress</span>
                ) : completedResult ? (
                  <span className="inline-flex items-center gap-1 rounded-[var(--radius-input)] border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Verified
                  </span>
                ) : null}
              </div>

              <div className="divide-y divide-rule overflow-hidden rounded-[var(--radius-input)] border border-rule bg-cotton">
                {stageOrder.map((key, idx) => {
                  const card = stages[key];
                  const isActive = card.status === "running";
                  const isDone = card.status === "done";
                  const isWarn = card.status === "warning";

                  return (
                    <div
                      key={key}
                      className={`px-4 py-3 transition-colors duration-[var(--dur-micro)] ${
                        isActive ? "bg-band-butter/40" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`fig flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                              isActive
                                ? "bg-board text-board-type"
                                : isDone
                                  ? "bg-success/12 text-success"
                                  : isWarn
                                    ? "bg-accent/25 text-ink"
                                    : "bg-paper-2 text-muted"
                            }`}
                          >
                            {isActive ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isDone ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : (
                              idx + 1
                            )}
                          </span>
                          <p
                            className={`truncate text-sm font-medium ${
                              card.status === "idle" ? "text-muted" : "text-ink"
                            }`}
                          >
                            {card.label.replace(/^\d+\.\s*/, "")}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {card.iteration > 1 ? (
                            <span className="coral-seal text-xs">Refined</span>
                          ) : null}
                          <span
                            className={`text-xs ${
                              isActive
                                ? "font-medium text-ink"
                                : isDone
                                  ? "text-success"
                                  : isWarn
                                    ? "text-accent-ink"
                                    : "text-muted"
                            }`}
                          >
                            {isActive
                              ? "Running"
                              : isDone
                                ? "Done"
                                : isWarn
                                  ? "Adjusted"
                                  : "Pending"}
                          </span>
                        </div>
                      </div>

                      {card.status !== "idle" ? (
                        <p className="mt-1.5 pl-9 text-xs leading-relaxed text-muted">
                          {card.message}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {repairEvents.length > 0 ? (
                <div className="mt-3 rounded-[var(--radius-input)] border border-rule bg-cotton p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Wrench className="h-3.5 w-3.5 text-accent-2" />
                    Automatic refinements
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs text-muted">
                    {repairEvents.map((ev, idx) => (
                      <li key={idx}>{ev}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {usedOfflineFallback ? (
                <div className="mt-3 rounded-[var(--radius-input)] border border-rule bg-band-butter px-3 py-2.5 text-xs text-ink-2">
                  Generated using the built-in offline template planner because
                  live AI services were unreachable.
                </div>
              ) : null}
            </div>

            {completedResult ? (
              <div className="mt-4 rounded-[var(--radius-input)] border border-success/30 bg-cotton p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      Event ready — opening workspace
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      Schedule, budget, checklist, and guest microsite are live.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/events/${completedResult.eventId}`}
                      className="btn-ink min-h-9 px-3 text-xs"
                    >
                      <span>Open workspace</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href={`/e/${completedResult.slug}`}
                      target="_blank"
                      className="btn-card min-h-9 px-3 text-xs"
                    >
                      <span>Guest page</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      ) : null}
    </section>
  );
}
