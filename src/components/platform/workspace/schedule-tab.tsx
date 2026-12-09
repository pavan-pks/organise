"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Plus, Trash2, Wrench } from "lucide-react";
import { formatTimeRange } from "@/lib/format";
import type { WorkspaceScheduleItem } from "./types";

interface ScheduleTabProps {
  scheduleItems: WorkspaceScheduleItem[];
  defaultStartLocal: string;
  defaultEndLocal: string;
  isPending: boolean;
  onAddSession: (input: {
    activity: string;
    owner: string;
    startTimeLocal: string;
    endTimeLocal: string;
  }) => Promise<boolean>;
  onDeleteSession: (scheduleItemId: number) => void;
  deletingSessionId: number | null;
}

export function ScheduleTab({
  scheduleItems,
  defaultStartLocal,
  defaultEndLocal,
  isPending,
  onAddSession,
  onDeleteSession,
  deletingSessionId,
}: ScheduleTabProps) {
  const [showAddSession, setShowAddSession] = useState(false);
  const [activity, setActivity] = useState("");
  const [owner, setOwner] = useState("Organizer");
  const [startTimeLocal, setStartTimeLocal] = useState(defaultStartLocal);
  const [endTimeLocal, setEndTimeLocal] = useState(defaultEndLocal);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await onAddSession({
      activity,
      owner,
      startTimeLocal,
      endTimeLocal,
    });
    if (ok) {
      setActivity("");
      setShowAddSession(false);
    }
  };

  return (
    <section className="stock p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-ink">
            Event timeline
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Chronological run-of-show in Asia/Kolkata (IST).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="coral-seal fig text-xs">
            {scheduleItems.length} session{scheduleItems.length === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            onClick={() => setShowAddSession((prev) => !prev)}
            className="btn-ink min-h-9 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showAddSession ? "Cancel" : "Add session"}</span>
          </button>
        </div>
      </div>

      {showAddSession ? (
        <form
          onSubmit={handleSubmit}
          className="mb-6 grid gap-3 rounded-[var(--radius-input)] border border-rule bg-paper p-4 sm:grid-cols-12"
        >
          <div className="sm:col-span-4">
            <label
              htmlFor="new-session-activity"
              className="mb-1 block text-xs font-medium text-ink"
            >
              Session activity
            </label>
            <input
              id="new-session-activity"
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
              placeholder="Lightning talks & Q&A"
              className="field-input"
            />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="new-session-owner"
              className="mb-1 block text-xs font-medium text-ink"
            >
              Owner
            </label>
            <input
              id="new-session-owner"
              type="text"
              required
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              className="field-input"
            />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="new-session-start"
              className="mb-1 block text-xs font-medium text-ink"
            >
              Start
            </label>
            <input
              id="new-session-start"
              type="datetime-local"
              required
              value={startTimeLocal}
              onChange={(e) => setStartTimeLocal(e.target.value)}
              className="field-input fig"
            />
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="new-session-end"
              className="mb-1 block text-xs font-medium text-ink"
            >
              End
            </label>
            <input
              id="new-session-end"
              type="datetime-local"
              required
              value={endTimeLocal}
              onChange={(e) => setEndTimeLocal(e.target.value)}
              className="field-input fig"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={isPending}
              className="btn-ink w-full text-xs"
            >
              Save session
            </button>
          </div>
        </form>
      ) : null}

      {scheduleItems.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">
          No schedule blocks added yet.
        </p>
      ) : (
        <ol className="relative space-y-0">
          {scheduleItems.map((item, idx) => {
            const startMs = Date.parse(item.startTime);
            const endMs = Date.parse(item.endTime);
            const durationMins =
              !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs
                ? Math.round((endMs - startMs) / 60000)
                : null;
            const isLast = idx === scheduleItems.length - 1;

            return (
              <li
                key={item.id}
                className="relative flex flex-col gap-2 pb-6 sm:flex-row sm:gap-6"
              >
                <div className="shrink-0 sm:w-40 sm:pt-0.5 sm:text-right">
                  <p className="fig text-xs font-semibold text-ink">
                    {formatTimeRange(item.startTime, item.endTime)}
                  </p>
                  {durationMins !== null ? (
                    <p className="fig mt-0.5 text-xs text-muted">
                      {durationMins} min
                    </p>
                  ) : null}
                </div>

                <div className="relative hidden shrink-0 flex-col items-center sm:flex">
                  <span
                    className={`mt-1.5 h-3 w-3 rounded-full border-2 border-ink ${
                      item.wasFixedByCritic ? "bg-accent" : "bg-cotton"
                    }`}
                  />
                  {!isLast ? (
                    <span className="mt-1.5 w-px flex-1 bg-rule" />
                  ) : null}
                </div>

                <div
                  className={`flex flex-1 flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] border p-4 ${
                    item.wasFixedByCritic
                      ? "border-accent bg-band-butter/50"
                      : "border-rule bg-paper"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">
                      {item.activity}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Owner:{" "}
                      <span className="font-medium text-ink-2">{item.owner}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {item.wasFixedByCritic ? (
                      <span className="coral-seal text-xs">
                        <Wrench className="h-3 w-3" />
                        Auto-adjusted
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onDeleteSession(item.id)}
                      disabled={isPending && deletingSessionId === item.id}
                      aria-label={`Remove ${item.activity}`}
                      className="rounded-[var(--radius-input)] border border-rule bg-cotton p-1.5 text-muted transition-colors duration-[var(--dur-micro)] hover:border-error hover:text-error disabled:opacity-50"
                    >
                      {deletingSessionId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
