"use client";

import { useState } from "react";
import {
  CalendarClock,
  Check,
  Copy,
  MapPin,
  Printer,
  RotateCcw,
  Ticket,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import type { RsvpRegistrationRecord, RsvpStatus } from "@/actions/rsvp";

export interface RsvpPassCardProps {
  registration: RsvpRegistrationRecord;
  eventTitle: string;
  eventWindow: string;
  venueName: string;
  venueAddress: string;
  accentColor: string;
  alreadyRegistered?: boolean;
  onRegisterAnother?: () => void;
}

function getSafeAccent(color: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#2563eb";
}

function getContrastText(hex: string): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#0f172a" : "#ffffff";
}

const STATUS_META: Record<
  RsvpStatus,
  { label: string; helper: string; badgeClass: string }
> = {
  APPROVED: {
    label: "APPROVED",
    helper: "Confirmed entry pass. Present this QR code at check-in.",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  PENDING: {
    label: "PENDING",
    helper:
      "Your RSVP is awaiting host approval. Keep this pass code for reference.",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  WAITLIST: {
    label: "WAITLIST",
    helper:
      "All confirmed seats are currently filled. You are on the priority waitlist.",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
  },
  REJECTED: {
    label: "REJECTED",
    helper: "This registration was not approved by the event host.",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
};

export function RsvpPassCard({
  registration,
  eventTitle,
  eventWindow,
  venueName,
  venueAddress,
  accentColor,
  alreadyRegistered = false,
  onRegisterAnother,
}: RsvpPassCardProps) {
  const [copied, setCopied] = useState(false);
  const safeAccent = getSafeAccent(accentColor);
  const contrastText = getContrastText(safeAccent);
  const statusInfo = STATUS_META[registration.status];

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(registration.ticketCode);
      setCopied(true);
      toast.success("Ticket code copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Unable to copy ticket code");
    }
  };

  const handlePrintPass = () => {
    window.print();
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm print:shadow-none print:border-slate-300">
      <div
        className="px-6 py-4"
        style={{ backgroundColor: safeAccent, color: contrastText }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-5 w-5 shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-widest opacity-90">
              Event Pass
            </span>
          </div>
          <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-semibold text-slate-900">
            {statusInfo.label}
          </span>
        </div>
        <h3 className="mt-2 text-lg font-bold leading-snug">{eventTitle}</h3>
      </div>

      <div className="space-y-5 p-6">
        {alreadyRegistered ? (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs font-medium text-blue-900">
            Pass recovered for <span className="font-semibold">{registration.guestEmail}</span> — showing your existing registration.
          </div>
        ) : null}

        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-5">
          <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
            <QRCodeSVG
              value={registration.ticketCode}
              size={148}
              level="M"
              includeMargin={false}
            />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="font-mono text-sm font-bold tracking-wider text-slate-900 tabular-nums">
              {registration.ticketCode}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              aria-label="Copy ticket code"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 print:hidden"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        <div className="space-y-3 text-sm">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Attendee
              </p>
              <p className="mt-0.5 font-semibold text-slate-950">
                {registration.guestName}
              </p>
              <p className="text-xs text-slate-600">{registration.guestEmail}</p>
            </div>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusInfo.badgeClass}`}
            >
              {statusInfo.label}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-slate-600">
            {statusInfo.helper}
          </p>

          <div className="space-y-2 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
            <div className="flex items-start gap-2">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <span className="font-medium tabular-nums">{eventWindow}</span>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div>
                <p className="font-medium text-slate-900">{venueName}</p>
                <p className="text-slate-600">{venueAddress}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 print:hidden">
          <button
            type="button"
            onClick={handlePrintPass}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            Print / Save Pass
          </button>
          {onRegisterAnother ? (
            <button
              type="button"
              onClick={onRegisterAnother}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw className="h-4 w-4" />
              New RSVP
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
