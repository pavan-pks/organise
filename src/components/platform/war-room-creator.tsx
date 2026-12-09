"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  Database,
  ExternalLink,
  Loader2,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { formatINR } from "@/lib/format";
import { DEMO_EVENT_PRESETS, getPresetTimeWindow, type DemoEventPreset } from "@/lib/presets";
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
}

type StageCardState = {
  agent: SSEStageAgent;
  label: string;
  subtitle: string;
  status: "idle" | "running" | "done" | "warning";
  iteration: number;
  provider?: string;
  model?: string;
  fallbackUsed?: boolean;
  message: string;
  details?: string[];
};

const INITIAL_STAGES: Record<SSEStageAgent, StageCardState> = {
  mastermind: {
    agent: "mastermind",
    label: "1. Mastermind",
    subtitle: "Groq Strategist",
    status: "idle",
    iteration: 1,
    message: "Waiting to analyze prompt, budget ceiling, and venue constraints.",
  },
  workhorse: {
    agent: "workhorse",
    label: "2. Workhorse",
    subtitle: "Gemini Executor & Patcher",
    status: "idle",
    iteration: 1,
    message: "Waiting for strategy to draft schedule, budget, checklist & microsite.",
  },
  guardrails: {
    agent: "guardrails",
    label: "3a. Deterministic Guardrails",
    subtitle: "TypeScript Math & Overlap Engine",
    status: "idle",
    iteration: 1,
    message: "Verifies sum(planned) <= cap, zero overlaps, capacity & venue collisions.",
  },
  critic: {
    agent: "critic",
    label: "3b. Devil's Advocate",
    subtitle: "Groq 120B Risk Auditor",
    status: "idle",
    iteration: 1,
    message: "Audits setup/teardown buffers, per-head catering, and contingency.",
  },
  persisting: {
    agent: "persisting",
    label: "4. Persisting Plan",
    subtitle: "Neon PostgreSQL Atomic Save",
    status: "idle",
    iteration: 1,
    message: "Saves event, schedule, budget, checklist & public microsite slug.",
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
      `Microsite modules: ${(record.recommendedModuleKeys as unknown[]).map(String).join(", ")}`,
    );
  }
  if (
    typeof record.scheduleCount === "number" &&
    typeof record.budgetCount === "number"
  ) {
    details.push(
      `Drafted ${record.scheduleCount} schedule blocks, ${record.budgetCount} budget items, ${String(record.checklistCount ?? 0)} checklist tasks`,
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
        const sev = "severity" in f ? String((f as { severity: unknown }).severity) : "NOTE";
        details.push(`[${sev}] ${String((f as { issue: unknown }).issue)}`);
      }
    }
  }
  if (record.revisionRequested === true) {
    details.unshift("Iteration 1 -> Iteration 2 repair loop triggered.");
  }
  if (record.repaired === true) {
    details.unshift("Safety-net deterministic repair applied.");
  }
  return details;
}

export function WarRoomCreator({ venues }: WarRoomCreatorProps) {
  const router = useRouter();
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    toast.success(`Loaded "${preset.label}" preset`);
  };

  const resetWarRoom = () => {
    setStages(INITIAL_STAGES);
    setRepairEvents([]);
    setStreamError(null);
    setCompletedResult(null);
  };

  const handleLaunch = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isRunning) return;

    if (!selectedVenue) {
      toast.error("Please create a venue before launching the War Room.");
      return;
    }

    const startIso = startTimeLocal ? new Date(startTimeLocal).toISOString() : "";
    const endIso = endTimeLocal ? new Date(endTimeLocal).toISOString() : "";

    if (!startIso || !endIso || Date.parse(endIso) <= Date.parse(startIso)) {
      const msg = "End date/time must be strictly after start date/time.";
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

    resetWarRoom();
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
          const details = extractStageDetails(parsedEvent);
          setStages((prev) => ({
            ...prev,
            [parsedEvent.agent]: {
              ...prev[parsedEvent.agent],
              status: parsedEvent.status,
              iteration: parsedEvent.iteration,
              provider: parsedEvent.provider ?? prev[parsedEvent.agent].provider,
              model: parsedEvent.model ?? prev[parsedEvent.agent].model,
              fallbackUsed:
                parsedEvent.fallbackUsed ?? prev[parsedEvent.agent].fallbackUsed,
              message: parsedEvent.message,
              details: details.length > 0 ? details : prev[parsedEvent.agent].details,
            },
          }));

          if (
            parsedEvent.iteration === 2 ||
            parsedEvent.status === "warning"
          ) {
            setRepairEvents((prev) => {
              const entry = `[Iter ${parsedEvent.iteration} · ${parsedEvent.agent}] ${parsedEvent.message}`;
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
          toast.success("3-Agent Event Plan verified & saved!");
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
        err instanceof Error ? err.message : "Failed to run 3-Agent War Room.";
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
        return BrainCircuit;
      case "workhorse":
        return Cpu;
      case "guardrails":
        return ShieldCheck;
      case "critic":
        return ShieldAlert;
      case "persisting":
        return Database;
    }
  };

  const hasStarted =
    isRunning ||
    completedResult !== null ||
    streamError !== null ||
    stageOrder.some((k) => stages[k].status !== "idle");

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="border-b border-slate-200 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                <Sparkles className="h-3.5 w-3.5" />
                AI Event Creator
              </span>
              <span className="text-xs font-medium text-slate-500">
                Max 2 Critic Revision Iterations
              </span>
            </div>
            <h1 className="mt-1.5 text-xl font-bold tracking-tight text-slate-950">
              Launch a New Event in the 3-Agent War Room
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              1-Click Demo Presets:
            </span>
            {DEMO_EVENT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={isRunning}
                onClick={() => applyPreset(preset)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                  activePresetId === preset.id
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-8 p-6 lg:grid-cols-12">
        <form onSubmit={handleLaunch} className="space-y-4 lg:col-span-6">
          {venues.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">No venues configured yet.</p>
              <p className="mt-1 text-xs text-amber-800">
                Create at least one venue with capacity before generating an
                event plan.
              </p>
              <Link
                href="/venues"
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
              >
                Go to Venues Manager
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="creator-venue"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Venue
              </label>
              <select
                id="creator-venue"
                value={selectedVenue?.id ?? ""}
                disabled={venues.length === 0 || isRunning}
                onChange={(e) => setVenueId(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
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
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Event Type
              </label>
              <select
                id="creator-type"
                value={eventType}
                disabled={isRunning}
                onChange={(e) => setEventType(e.target.value as EventType)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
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
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
            >
              Event Title{" "}
              <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="creator-title"
              type="text"
              value={title}
              disabled={isRunning}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Leave blank to let Workhorse name it, or type a title"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="creator-start"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Start Date &amp; Time
              </label>
              <input
                id="creator-start"
                type="datetime-local"
                required
                value={startTimeLocal}
                disabled={isRunning}
                onChange={(e) => setStartTimeLocal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="creator-end"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                End Date &amp; Time
              </label>
              <input
                id="creator-end"
                type="datetime-local"
                required
                value={endTimeLocal}
                disabled={isRunning}
                onChange={(e) => setEndTimeLocal(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="creator-budget"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Total Budget Cap (INR)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-slate-500">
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
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-7 text-sm text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Hard cap: {formatINR(totalBudget)}
              </p>
            </div>

            <div>
              <label
                htmlFor="creator-seats"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Seat Limit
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
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              {selectedVenue ? (
                <p
                  className={`mt-1 text-[11px] tabular-nums ${
                    seatLimit > selectedVenue.capacity
                      ? "font-semibold text-rose-600"
                      : "text-slate-500"
                  }`}
                >
                  Venue capacity: {selectedVenue.capacity} seats
                </p>
              ) : null}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Require Organizer Approval
              </p>
              <p className="text-xs text-slate-500">
                Hold new RSVPs as PENDING until manually approved in Guests tab.
              </p>
            </div>
            <input
              type="checkbox"
              checked={requireApproval}
              disabled={isRunning}
              onChange={(e) => setRequireApproval(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
          </label>

          <div>
            <label
              htmlFor="creator-prompt"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
            >
              Event Brief &amp; Requirements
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
              placeholder="Describe tracks, catering preferences, AV needs, prizes, speaker sessions, or special constraints..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {streamError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <p className="font-semibold">War Room Blocked / Error</p>
                <p className="mt-0.5">{streamError}</p>
              </div>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={isRunning || venues.length === 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRunning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>3-Agent War Room Running...</span>
              </>
            ) : (
              <>
                <Rocket className="h-4 w-4" />
                <span>Launch 3-Agent War Room</span>
              </>
            )}
          </button>
        </form>

        {/* Live 3-Agent War Room Stream Visualizer */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/80 p-5 lg:col-span-6">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-950">
                  Live 3-Agent War Room Stream
                </h2>
                <p className="text-xs text-slate-500">
                  {hasStarted
                    ? "Real-time SSE orchestration telemetry & guardrail checks"
                    : "Choose a preset or enter a brief, then launch to watch the agents collaborate"}
                </p>
              </div>
              {isRunning ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-2.5 py-1 text-[11px] font-semibold text-blue-700">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600" />
                  Live SSE
                </span>
              ) : completedResult ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Verified
                </span>
              ) : null}
            </div>

            <div className="space-y-3">
              {stageOrder.map((key) => {
                const card = stages[key];
                const Icon = getStageIcon(key);
                const borderStyle =
                  card.status === "running"
                    ? "border-blue-400 bg-white ring-2 ring-blue-100"
                    : card.status === "done"
                      ? "border-emerald-200 bg-white"
                      : card.status === "warning"
                        ? "border-amber-300 bg-amber-50/60"
                        : "border-slate-200 bg-white/60";

                return (
                  <div
                    key={key}
                    className={`rounded-xl border p-3.5 transition-all ${borderStyle}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            card.status === "running"
                              ? "bg-blue-600 text-white"
                              : card.status === "done"
                                ? "bg-emerald-100 text-emerald-700"
                                : card.status === "warning"
                                  ? "bg-amber-100 text-amber-700"
                                  : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {card.status === "running" ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Icon className="h-4 w-4" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs font-bold text-slate-950">
                              {card.label}
                            </p>
                            <span className="text-[11px] text-slate-500">
                              {card.subtitle}
                            </span>
                            {card.iteration > 1 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                <Wrench className="h-2.5 w-2.5" />
                                Iter 2 Repair
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-700">
                            {card.message}
                          </p>
                          {card.details && card.details.length > 0 ? (
                            <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-600">
                              {card.details.map((d, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
                                  <span>{d}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      </div>

                      {card.provider ? (
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                            {card.provider}
                          </span>
                          {card.model ? (
                            <span className="font-mono text-[10px] text-slate-500">
                              {card.model}
                            </span>
                          ) : null}
                          {card.fallbackUsed ? (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Fallback Active
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {repairEvents.length > 0 ? (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  <Wrench className="h-3.5 w-3.5" />
                  Iteration 1 → 2 Audit &amp; Repair Highlights
                </p>
                <ul className="mt-1.5 space-y-1 text-[11px] text-amber-800">
                  {repairEvents.map((ev, idx) => (
                    <li key={idx}>{ev}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {completedResult ? (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-emerald-950">
                    Event Ready! Opening Workspace...
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-800 tabular-nums">
                    Iterations run: {completedResult.auditSummary.iterationsRun} ·
                    Repaired items: {completedResult.auditSummary.fixedItemCount}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/events/${completedResult.eventId}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <span>Open Workspace</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href={`/e/${completedResult.slug}`}
                    target="_blank"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    <span>Public Microsite</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
