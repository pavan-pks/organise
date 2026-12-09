"use client";

import type { FormEvent } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  Loader2,
  QrCode,
  UserCheck,
  UserX,
} from "lucide-react";
import type { RegistrationStatus } from "@/actions/events";
import type { GuestFilter, WorkspaceRegistrationItem } from "./types";

interface GuestCounts {
  ALL: number;
  PENDING: number;
  APPROVED: number;
  WAITLIST: number;
  REJECTED: number;
  checkedInCount: number;
}

interface GuestsTabProps {
  seatLimit: number;
  seatPercent: number;
  micrositePath: string;
  registrations: WorkspaceRegistrationItem[];
  filteredRegistrations: WorkspaceRegistrationItem[];
  guestCounts: GuestCounts;
  guestFilter: GuestFilter;
  onGuestFilterChange: (filter: GuestFilter) => void;
  ticketInput: string;
  onTicketInputChange: (val: string) => void;
  onCheckInSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onPerformCheckIn: (ticketCode: string) => void;
  onUpdateStatus: (
    registrationId: number,
    status: "APPROVED" | "REJECTED" | "WAITLIST",
  ) => void;
  onExportCsv: () => void;
  updatingGuestId: number | null;
  isCheckingIn: boolean;
  isPending: boolean;
  formatCheckInTime: (iso: string) => string;
}

const FILTER_OPTIONS: GuestFilter[] = [
  "ALL",
  "PENDING",
  "APPROVED",
  "WAITLIST",
  "REJECTED",
];

function getStatusBadgeClass(status: RegistrationStatus): string {
  switch (status) {
    case "APPROVED":
      return "border-success/30 bg-band-mint text-success";
    case "PENDING":
      return "border-accent bg-band-butter text-ink";
    case "WAITLIST":
      return "border-rule bg-band-sky text-ink";
    case "REJECTED":
      return "border-error/30 bg-error/10 text-error";
  }
}

export function GuestsTab({
  seatLimit,
  seatPercent,
  micrositePath,
  registrations,
  filteredRegistrations,
  guestCounts,
  guestFilter,
  onGuestFilterChange,
  ticketInput,
  onTicketInputChange,
  onCheckInSubmit,
  onPerformCheckIn,
  onUpdateStatus,
  onExportCsv,
  updatingGuestId,
  isCheckingIn,
  isPending,
  formatCheckInTime,
}: GuestsTabProps) {
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="stock p-6 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-ink">
              Live seat capacity
            </h2>
            <span className="fig text-sm font-semibold text-ink">
              {guestCounts.APPROVED} / {seatLimit} approved
            </span>
          </div>
          <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-paper-3">
            <div
              className={`h-full rounded-full ${
                seatPercent >= 100 ? "bg-accent" : "bg-ink"
              }`}
              style={{ width: `${seatPercent}%` }}
            />
          </div>
          <div className="fig mt-3 flex flex-wrap gap-4 text-xs text-muted">
            <span>Checked in: {guestCounts.checkedInCount}</span>
            <span>Pending: {guestCounts.PENDING}</span>
            <span>Waitlist: {guestCounts.WAITLIST}</span>
            <span>Rejected: {guestCounts.REJECTED}</span>
          </div>
        </section>

        <section className="stock p-6 lg:col-span-6">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-accent-2" />
            <h2 className="font-display text-base font-semibold text-ink">
              QR / ticket code check-in
            </h2>
          </div>
          <form
            onSubmit={onCheckInSubmit}
            className="mt-3 flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={ticketInput}
              onChange={(e) => onTicketInputChange(e.target.value)}
              placeholder="Enter ticket code (e.g. ORG-XXXXXXXX)"
              aria-label="Ticket code"
              className="field-input fig min-w-0 flex-1 uppercase placeholder:normal-case"
            />
            <button
              type="submit"
              disabled={isPending && isCheckingIn}
              className="btn-ink min-h-10 px-4 text-sm"
            >
              {isCheckingIn ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ClipboardCheck className="h-4 w-4" />
              )}
              <span>Check in</span>
            </button>
          </form>
        </section>
      </div>

      <section className="stock p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {FILTER_OPTIONS.map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => onGuestFilterChange(filter)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-[var(--radius-input)] border px-3 text-xs font-medium transition-colors duration-[var(--dur-micro)] ${
                  guestFilter === filter
                    ? "border-ink bg-board text-board-type"
                    : "border-rule bg-paper text-muted hover:text-ink"
                }`}
              >
                <span>{filter}</span>
                <span className="fig opacity-80">({guestCounts[filter]})</span>
              </button>
            ))}
          </div>

          {registrations.length > 0 ? (
            <button
              type="button"
              onClick={onExportCsv}
              className="btn-card min-h-9 px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
          ) : null}
        </div>

        {filteredRegistrations.length === 0 ? (
          <div className="rounded-[var(--radius-input)] border border-dashed border-rule-2 p-8 text-center">
            <p className="text-sm font-semibold text-ink">
              No guests in {guestFilter}
            </p>
            <p className="mt-1 text-xs text-muted">
              Share your guest microsite ({micrositePath}) to collect RSVPs and
              issue QR passes.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredRegistrations.map((reg) => {
              const isBusy = updatingGuestId === reg.id;
              const answerEntries = Object.entries(reg.customAnswers ?? {});
              return (
                <div
                  key={reg.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-input)] border border-rule bg-paper p-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink">
                        {reg.guestName}
                      </p>
                      <span
                        className={`rounded-[var(--radius-input)] border px-2 py-0.5 text-xs font-medium ${getStatusBadgeClass(reg.status)}`}
                      >
                        {reg.status}
                      </span>
                      <code className="fig rounded-[var(--radius-input)] border border-rule bg-cotton px-2 py-0.5 text-xs text-ink-2">
                        {reg.ticketCode}
                      </code>
                      {reg.checkedInAt ? (
                        <span className="coral-seal fig text-xs">
                          <CheckCircle2 className="h-3 w-3" />
                          Checked in {formatCheckInTime(reg.checkedInAt)}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted">{reg.guestEmail}</p>
                    {answerEntries.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {answerEntries.map(([k, v]) => (
                          <span
                            key={k}
                            className="rounded-[var(--radius-input)] border border-rule bg-cotton px-2 py-0.5 text-xs text-ink-2"
                          >
                            <span className="font-medium">{k}:</span> {v}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {reg.status === "APPROVED" && !reg.checkedInAt ? (
                      <button
                        type="button"
                        onClick={() => onPerformCheckIn(reg.ticketCode)}
                        disabled={isPending}
                        className="btn-ink min-h-8 px-2.5 text-xs"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" />
                        <span>Check in</span>
                      </button>
                    ) : null}

                    {reg.status !== "APPROVED" ? (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(reg.id, "APPROVED")}
                        disabled={isPending && isBusy}
                        className="btn-card min-h-8 px-2.5 text-xs"
                      >
                        <UserCheck className="h-3.5 w-3.5 text-success" />
                        <span>Approve</span>
                      </button>
                    ) : null}

                    {reg.status !== "WAITLIST" ? (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(reg.id, "WAITLIST")}
                        disabled={isPending && isBusy}
                        className="btn-card min-h-8 px-2.5 text-xs"
                      >
                        <span>Waitlist</span>
                      </button>
                    ) : null}

                    {reg.status !== "REJECTED" ? (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(reg.id, "REJECTED")}
                        disabled={isPending && isBusy}
                        className="inline-flex min-h-8 items-center gap-1 rounded-[var(--radius-input)] border border-error/30 bg-cotton px-2.5 text-xs font-medium text-error transition-colors duration-[var(--dur-micro)] hover:bg-error/10 disabled:opacity-50"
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
  );
}
