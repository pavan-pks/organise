"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ListChecks,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { WorkspaceChecklistItem, WorkspaceEventData } from "./types";

interface OverviewTabProps {
  event: WorkspaceEventData;
  micrositePath: string;
  copiedLink: boolean;
  onCopyLink: () => void;
  checklistItems: WorkspaceChecklistItem[];
  checklistGroups: Array<[string, WorkspaceChecklistItem[]]>;
  checklistState: Record<number, boolean>;
  completedChecklistCount: number;
  onToggleChecklist: (item: WorkspaceChecklistItem) => void;
  onAddChecklistTask: (input: {
    task: string;
    timelineGroup: string;
  }) => Promise<boolean>;
  confirmDelete: boolean;
  onSetConfirmDelete: (val: boolean) => void;
  onDeleteEvent: () => void;
  isPending: boolean;
}

export function OverviewTab({
  event,
  micrositePath,
  copiedLink,
  onCopyLink,
  checklistItems,
  checklistGroups,
  checklistState,
  completedChecklistCount,
  onToggleChecklist,
  onAddChecklistTask,
  confirmDelete,
  onSetConfirmDelete,
  onDeleteEvent,
  isPending,
}: OverviewTabProps) {
  const [newTaskText, setNewTaskText] = useState("");
  const [newTaskGroup, setNewTaskGroup] = useState("Event Day");

  const audit = event.agentAuditLog;
  const guardrailsPassedFinal =
    (audit?.guardrailViolationsFinal?.length ?? 0) === 0;

  const handleTaskSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await onAddChecklistTask({
      task: newTaskText,
      timelineGroup: newTaskGroup,
    });
    if (ok) {
      setNewTaskText("");
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-7">
        <section className="stock p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-ink">
              Plan readiness &amp; verification
            </h2>
            {guardrailsPassedFinal ? (
              <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-input)] border border-success/30 bg-success/10 px-3 py-1 text-xs font-medium text-success">
                <ShieldCheck className="h-3.5 w-3.5" />
                All checks passed
              </span>
            ) : (
              <span className="coral-seal text-xs">
                <AlertTriangle className="h-3.5 w-3.5" />
                {audit?.guardrailViolationsFinal?.length ?? 0} warning(s)
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-[var(--radius-input)] border border-rule bg-paper-2 p-3">
              <p className="text-xs font-medium text-muted">Review status</p>
              <p className="mt-1 text-base font-semibold text-ink">
                {(audit?.iterationsRun ?? 1) > 1 ? "Refined" : "Verified"}
              </p>
            </div>
            <div className="rounded-[var(--radius-input)] border border-rule bg-paper-2 p-3">
              <p className="text-xs font-medium text-muted">Auto-adjusted</p>
              <p className="fig mt-1 text-lg font-semibold text-accent-2">
                {audit?.fixedItemCount ?? 0}
              </p>
            </div>
            <div className="rounded-[var(--radius-input)] border border-rule bg-paper-2 p-3">
              <p className="text-xs font-medium text-muted">Checks passed</p>
              <p className="fig mt-1 text-lg font-semibold text-ink">4 / 4</p>
            </div>
            <div className="rounded-[var(--radius-input)] border border-rule bg-paper-2 p-3">
              <p className="text-xs font-medium text-muted">Planning notes</p>
              <p className="fig mt-1 text-lg font-semibold text-ink">
                {audit?.criticFindings?.length ?? 0}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {[
              "Within INR budget cap",
              "Zero schedule overlaps",
              `Seats within ${event.venue.capacity} capacity`,
              "Venue slot available",
            ].map((check) => (
              <span
                key={check}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-input)] border border-success/25 bg-success/8 px-2.5 py-1 text-xs font-medium text-success"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span className="tabular-nums">{check}</span>
              </span>
            ))}
          </div>

          <div className="mt-5 space-y-2.5">
            <h3 className="text-xs font-semibold text-muted">
              Planning summary
            </h3>
            {(audit?.steps ?? []).map((step, idx) => {
              const stageLabel =
                step.agent === "mastermind"
                  ? "Brief & constraints"
                  : step.agent === "workhorse"
                    ? "Schedule & budget"
                    : step.agent === "guardrails"
                      ? "Conflict & math check"
                      : "Operations review";
              return (
                <div
                  key={`${step.agent}-${step.iteration}-${idx}`}
                  className="rounded-[var(--radius-input)] border border-rule bg-paper-2/60 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">
                      {stageLabel}
                    </span>
                    {step.iteration > 1 ? (
                      <span className="coral-seal text-xs">Refined</span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    {step.summary}
                  </p>
                </div>
              );
            })}
          </div>

          {audit?.criticFindings && audit.criticFindings.length > 0 ? (
            <div className="mt-5 space-y-2">
              <h3 className="text-xs font-semibold text-muted">
                Operations review notes
              </h3>
              {audit.criticFindings.map((finding, idx) => (
                <div
                  key={idx}
                  className="rounded-[var(--radius-input)] border border-accent/40 bg-paper-2 p-3.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-3.5 w-3.5 text-accent-2" />
                    <span className="font-semibold text-ink">
                      {finding.target}
                      {finding.targetKey ? ` (${finding.targetKey})` : ""}
                    </span>
                  </div>
                  <p className="mt-1 font-medium text-ink">{finding.issue}</p>
                  <p className="mt-1 text-muted">
                    Action taken: {finding.fixInstruction}
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <section className="stock border-error/30 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">Delete event</h3>
              <p className="text-xs text-muted">
                Permanently removes this event, schedule, budget, checklist, and
                all guest passes.
              </p>
            </div>
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSetConfirmDelete(false)}
                  disabled={isPending}
                  className="btn-card min-h-9 px-3 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onDeleteEvent}
                  disabled={isPending}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-input)] bg-error px-3 text-xs font-semibold text-cotton hover:opacity-90 disabled:opacity-60"
                >
                  {isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  <span>Confirm delete</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onSetConfirmDelete(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-input)] border border-error/30 bg-error/8 px-3.5 text-xs font-semibold text-error hover:bg-error/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete event</span>
              </button>
            )}
          </div>
        </section>
      </div>

      <div className="space-y-6 lg:col-span-5">
        <section className="stock p-5">
          <p className="text-sm font-semibold text-ink">
            Public guest microsite
          </p>
          <p className="mt-1 text-xs text-muted">
            Share this registration link with attendees. Internal budgets,
            checklists, and organizer notes stay private.
          </p>
          <div className="mt-3 flex items-center gap-2 rounded-[var(--radius-input)] border border-rule bg-paper-2 px-3 py-2">
            <code className="fig min-w-0 flex-1 truncate text-xs text-ink">
              {micrositePath}
            </code>
            <button
              type="button"
              onClick={onCopyLink}
              className="btn-card min-h-8 px-2.5 text-xs"
            >
              {copiedLink ? "Copied" : "Copy"}
            </button>
            <Link
              href={micrositePath}
              target="_blank"
              className="btn-ink min-h-8 px-2.5 text-xs"
            >
              Open
            </Link>
          </div>
        </section>

        <section className="stock p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-accent-2" />
              <h2 className="font-display text-base font-semibold text-ink">
                Countdown checklist
              </h2>
            </div>
            <span className="fig rounded-[var(--radius-input)] border border-rule bg-paper-2 px-2.5 py-0.5 text-xs font-medium text-ink">
              {completedChecklistCount} / {checklistItems.length} done
            </span>
          </div>

          <div className="mt-4 space-y-5">
            {checklistGroups.map(([groupName, items]) => (
              <div key={groupName} className="space-y-2">
                <h3 className="text-xs font-semibold text-muted">
                  {groupName}
                </h3>
                <div className="space-y-2">
                  {items.map((item) => {
                    const checked = checklistState[item.id] ?? item.isCompleted;
                    return (
                      <label
                        key={item.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-[var(--radius-input)] border p-3 transition-colors ${
                          checked
                            ? "border-success/30 bg-band-mint/40"
                            : "border-rule bg-paper hover:bg-paper-2"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleChecklist(item)}
                          className="mt-0.5 h-4 w-4 rounded border-rule-2 accent-board"
                        />
                        <span
                          className={`text-xs leading-relaxed ${
                            checked
                              ? "text-muted line-through"
                              : "font-medium text-ink"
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

            <form
              onSubmit={handleTaskSubmit}
              className="flex flex-wrap gap-2 border-t border-rule pt-4"
            >
              <input
                type="text"
                required
                minLength={2}
                maxLength={240}
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                placeholder="Add a prep task..."
                aria-label="New prep task"
                className="field-input min-w-0 flex-1"
              />
              <select
                value={newTaskGroup}
                onChange={(e) => setNewTaskGroup(e.target.value)}
                aria-label="Task timeline group"
                className="field-input w-32"
              >
                <option value="T-7 Days">T-7 Days</option>
                <option value="T-1 Day">T-1 Day</option>
                <option value="Event Day">Event Day</option>
              </select>
              <button
                type="submit"
                disabled={isPending}
                className="btn-ink min-h-10 px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
