"use client";

import { useState, type FormEvent } from "react";
import {
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  HelpCircle,
  Layers,
  Loader2,
  MapPin,
  Mic,
  Shirt,
  Sparkles,
  Ticket,
  Trophy,
  Users,
  Utensils,
} from "lucide-react";
import { toast } from "sonner";
import {
  submitRsvpAction,
  type RsvpRegistrationRecord,
} from "@/actions/rsvp";
import { RsvpPassCard } from "@/components/public-event/rsvp-pass-card";
import type { DbPublicModules, DbPublicSection } from "@/db/schema";
import { formatEventWindow, formatTimeRange } from "@/lib/format";

export interface PublicSchedulePreviewItem {
  id: number;
  startTime: string;
  endTime: string;
  activity: string;
  owner: string;
}

export interface MicrositeEventData {
  slug: string;
  title: string;
  eventType: string;
  startTime: string;
  endTime: string;
  seatLimit: number;
  requireApproval: boolean;
  approvedCount: number;
  venueName: string;
  venueAddress: string;
  publicModules: DbPublicModules;
  scheduleItems: PublicSchedulePreviewItem[];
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

function hexToTint(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function formatEventTypeLabel(eventType: string): string {
  switch (eventType) {
    case "hackathon":
      return "Hackathon";
    case "party":
      return "Celebration";
    case "workshop":
      return "Hands-On Workshop";
    case "conference":
      return "Conference";
    default:
      return "Featured Event";
  }
}

function renderDynamicSection(
  section: DbPublicSection,
  index: number,
  accentColor: string,
) {
  const tintBg = hexToTint(accentColor, 0.08);

  switch (section.type) {
    case "prize_pool":
      return (
        <section
          key={`section-${index}-prize`}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ backgroundColor: tintBg, color: accentColor }}
              >
                <Trophy className="h-4.5 w-4.5" />
              </span>
              <h2 className="text-lg font-bold text-slate-950">
                {section.title}
              </h2>
            </div>
            <span
              className="rounded-full px-3 py-1 text-xs font-bold tabular-nums"
              style={{
                backgroundColor: tintBg,
                color: accentColor,
              }}
            >
              Total Pool: {section.totalPrize}
            </span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {section.prizes.map((prize, pIdx) => (
              <div
                key={`prize-${pIdx}`}
                className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4"
              >
                <Award
                  className="mt-0.5 h-4.5 w-4.5 shrink-0"
                  style={{ color: accentColor }}
                />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {prize.place}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-slate-600 tabular-nums">
                    {prize.reward}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      );

    case "tracks":
      return (
        <section
          key={`section-${index}-tracks`}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: tintBg, color: accentColor }}
            >
              <Layers className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-lg font-bold text-slate-950">
              {section.title}
            </h2>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {section.tracks.map((track, tIdx) => (
              <div
                key={`track-${tIdx}`}
                className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4"
              >
                <p className="text-sm font-bold text-slate-900">{track.name}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {track.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      );

    case "dress_code":
      return (
        <section
          key={`section-${index}-dress`}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: tintBg, color: accentColor }}
            >
              <Shirt className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-lg font-bold text-slate-950">
              {section.title}
            </h2>
          </div>
          <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <p className="text-base font-bold text-slate-950">{section.code}</p>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {section.notes}
            </p>
          </div>
        </section>
      );

    case "menu":
      return (
        <section
          key={`section-${index}-menu`}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: tintBg, color: accentColor }}
            >
              <Utensils className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-lg font-bold text-slate-950">
              {section.title}
            </h2>
          </div>
          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/50">
            {section.items.map((item, mIdx) => (
              <div key={`menu-${mIdx}`} className="p-4">
                <p className="text-sm font-semibold text-slate-900">
                  {item.course}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                  {item.details}
                </p>
              </div>
            ))}
          </div>
        </section>
      );

    case "prerequisites":
      return (
        <section
          key={`section-${index}-prereq`}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: tintBg, color: accentColor }}
            >
              <BookOpen className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-lg font-bold text-slate-950">
              {section.title}
            </h2>
          </div>
          <ul className="mt-4 space-y-2.5">
            {section.items.map((item, iIdx) => (
              <li
                key={`prereq-${iIdx}`}
                className="flex items-start gap-2.5 text-sm text-slate-700"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: accentColor }}
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      );

    case "learning_outcomes":
      return (
        <section
          key={`section-${index}-outcomes`}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: tintBg, color: accentColor }}
            >
              <Sparkles className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-lg font-bold text-slate-950">
              {section.title}
            </h2>
          </div>
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {section.items.map((item, lIdx) => (
              <li
                key={`outcome-${lIdx}`}
                className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 text-sm text-slate-700"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: accentColor }}
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      );

    case "speaker_bio":
      return (
        <section
          key={`section-${index}-speakers`}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: tintBg, color: accentColor }}
            >
              <Mic className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-lg font-bold text-slate-950">
              {section.title}
            </h2>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {section.speakers.map((speaker, sIdx) => (
              <div
                key={`speaker-${sIdx}`}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-4"
              >
                <p className="text-sm font-bold text-slate-950">
                  {speaker.name}
                </p>
                <p
                  className="text-xs font-semibold"
                  style={{ color: accentColor }}
                >
                  {speaker.role}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  {speaker.bio}
                </p>
              </div>
            ))}
          </div>
        </section>
      );

    case "highlights":
      return (
        <section
          key={`section-${index}-highlights`}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: tintBg, color: accentColor }}
            >
              <Sparkles className="h-4.5 w-4.5" />
            </span>
            <h2 className="text-lg font-bold text-slate-950">
              {section.title}
            </h2>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {section.items.map((item, hIdx) => (
              <div
                key={`highlight-${hIdx}`}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
              >
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {item.label}
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-950">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </section>
      );

    default: {
      const _exhaustive: never = section;
      return _exhaustive;
    }
  }
}

export function MicrositeView({ event }: { event: MicrositeEventData }) {
  const safeAccent = getSafeAccent(event.publicModules.accentColor);
  const contrastText = getContrastText(safeAccent);
  const tintBg = hexToTint(safeAccent, 0.08);
  const tintBorder = hexToTint(safeAccent, 0.22);

  const [approvedCount, setApprovedCount] = useState(event.approvedCount);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>(
    () => {
      const initial: Record<string, string> = {};
      for (const q of event.publicModules.customQuestions) {
        initial[q.key] = "";
      }
      return initial;
    },
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [passResult, setPassResult] = useState<{
    registration: RsvpRegistrationRecord;
    alreadyRegistered: boolean;
  } | null>(null);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const remainingSeats = Math.max(0, event.seatLimit - approvedCount);
  const isFull = remainingSeats === 0;
  const fillPercent = Math.min(
    100,
    Math.round((approvedCount / Math.max(1, event.seatLimit)) * 100),
  );
  const eventWindowLabel = formatEventWindow(event.startTime, event.endTime);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    if (guestName.trim().length < 2) {
      setFormError("Please enter your full name (at least 2 characters).");
      return;
    }

    if (!guestEmail.trim()) {
      setFormError("Please enter a valid email address.");
      return;
    }

    for (const q of event.publicModules.customQuestions) {
      if (q.required && !(customAnswers[q.key] ?? "").trim()) {
        setFormError(`Please answer "${q.label}".`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const cleanedAnswers: Record<string, string> = {};
      for (const [k, v] of Object.entries(customAnswers)) {
        const trimmed = v.trim();
        if (trimmed) {
          cleanedAnswers[k] = trimmed;
        }
      }

      const result = await submitRsvpAction({
        slug: event.slug,
        guestName: guestName.trim(),
        guestEmail: guestEmail.trim(),
        customAnswers: cleanedAnswers,
      });

      if (!result.ok) {
        setFormError(result.error);
        toast.error(result.error);
        return;
      }

      setPassResult({
        registration: result.registration,
        alreadyRegistered: result.alreadyRegistered,
      });

      if (!result.alreadyRegistered && result.registration.status === "APPROVED") {
        setApprovedCount((prev) => Math.min(event.seatLimit, prev + 1));
      }

      toast.success(
        result.alreadyRegistered
          ? "Existing RSVP pass retrieved"
          : result.registration.status === "APPROVED"
            ? "Seat confirmed! Your QR pass is ready."
            : result.registration.status === "WAITLIST"
              ? "Added to the event waitlist."
              : "RSVP submitted for host approval.",
      );
    } catch {
      const msg = "Something went wrong while submitting your RSVP.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetRsvp = () => {
    setPassResult(null);
    setGuestName("");
    setGuestEmail("");
    setFormError(null);
    const resetAnswers: Record<string, string> = {};
    for (const q of event.publicModules.customQuestions) {
      resetAnswers[q.key] = "";
    }
    setCustomAnswers(resetAnswers);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      <div
        className="h-1.5 w-full print:hidden"
        style={{ backgroundColor: safeAccent }}
      />

      <header className="border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className="inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide"
                  style={{
                    backgroundColor: tintBg,
                    color: safeAccent,
                  }}
                >
                  {formatEventTypeLabel(event.eventType)}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums ${
                    isFull
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-emerald-200 bg-emerald-50 text-emerald-700"
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  {isFull
                    ? `0 / ${event.seatLimit} seats remaining · Waitlist Open`
                    : `${remainingSeats} / ${event.seatLimit} seats remaining`}
                </span>
              </div>

              <h1 className="text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
                {event.title}
              </h1>

              <p className="text-base font-medium text-slate-700 sm:text-lg">
                {event.publicModules.tagline}
              </p>

              <p className="text-sm leading-relaxed text-slate-600">
                {event.publicModules.description}
              </p>
            </div>

            <div className="w-full shrink-0 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:w-auto lg:min-w-[300px]">
              <div className="space-y-3 text-sm">
                <div className="flex items-start gap-2.5">
                  <CalendarClock
                    className="mt-0.5 h-4.5 w-4.5 shrink-0"
                    style={{ color: safeAccent }}
                  />
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Date &amp; Time
                    </p>
                    <p className="font-semibold text-slate-900 tabular-nums">
                      {eventWindowLabel}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin
                    className="mt-0.5 h-4.5 w-4.5 shrink-0"
                    style={{ color: safeAccent }}
                  />
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Venue
                    </p>
                    <p className="font-semibold text-slate-900">
                      {event.venueName}
                    </p>
                    <p className="text-xs text-slate-600">
                      {event.venueAddress}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7 print:hidden">
            {event.publicModules.sections.map((section, index) =>
              renderDynamicSection(section, index, safeAccent),
            )}

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
                    style={{ backgroundColor: tintBg, color: safeAccent }}
                  >
                    <Clock className="h-4.5 w-4.5" />
                  </span>
                  <h2 className="text-lg font-bold text-slate-950">
                    Schedule &amp; Agenda
                  </h2>
                </div>
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  {event.scheduleItems.length} session
                  {event.scheduleItems.length === 1 ? "" : "s"}
                </span>
              </div>

              {event.scheduleItems.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">
                  Detailed agenda will be shared with registered attendees.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/50">
                  {event.scheduleItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-1.5 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">
                          {item.activity}
                        </p>
                        <p className="text-xs text-slate-500">
                          Hosted by {item.owner}
                        </p>
                      </div>
                      <span
                        className="inline-flex shrink-0 items-center self-start rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums sm:self-center"
                        style={{
                          backgroundColor: tintBg,
                          borderColor: tintBorder,
                          color: safeAccent,
                        }}
                      >
                        {formatTimeRange(item.startTime, item.endTime)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {event.publicModules.faq.length > 0 ? (
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                <div className="flex items-center gap-2.5">
                  <span
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl"
                    style={{ backgroundColor: tintBg, color: safeAccent }}
                  >
                    <HelpCircle className="h-4.5 w-4.5" />
                  </span>
                  <h2 className="text-lg font-bold text-slate-950">
                    Frequently Asked Questions
                  </h2>
                </div>

                <div className="mt-4 space-y-2.5">
                  {event.publicModules.faq.map((faqItem, idx) => {
                    const isOpen = openFaqIndex === idx;
                    return (
                      <div
                        key={`faq-${idx}`}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/50"
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setOpenFaqIndex(isOpen ? null : idx)
                          }
                          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-slate-900 transition hover:bg-slate-100/70"
                        >
                          <span>{faqItem.question}</span>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
                              isOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                        {isOpen ? (
                          <div className="border-t border-slate-200/70 bg-white px-4 py-3 text-xs leading-relaxed text-slate-600">
                            {faqItem.answer}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </div>

          <aside className="lg:col-span-5">
            <div className="lg:sticky lg:top-6">
              {passResult ? (
                <RsvpPassCard
                  registration={passResult.registration}
                  eventTitle={event.title}
                  eventWindow={eventWindowLabel}
                  venueName={event.venueName}
                  venueAddress={event.venueAddress}
                  accentColor={safeAccent}
                  alreadyRegistered={passResult.alreadyRegistered}
                  onRegisterAnother={handleResetRsvp}
                />
              ) : (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-6 py-5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-lg font-bold text-slate-950">
                        <Ticket
                          className="h-5 w-5"
                          style={{ color: safeAccent }}
                        />
                        {isFull ? "Join the Waitlist" : "Reserve Your Seat"}
                      </h2>
                      <span className="text-xs font-semibold text-slate-600 tabular-nums">
                        {remainingSeats} / {event.seatLimit} left
                      </span>
                    </div>

                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${fillPercent}%`,
                          backgroundColor: isFull ? "#d97706" : safeAccent,
                        }}
                      />
                    </div>

                    <p className="mt-2.5 text-xs text-slate-600">
                      {isFull
                        ? "Confirmed seats are currently full. Submit your details below to join the waitlist."
                        : event.requireApproval
                          ? "Host approval is enabled — your pass will be reviewed after submission."
                          : "Instant confirmation — receive your QR event pass immediately."}
                    </p>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-4 p-6">
                    <div>
                      <label
                        htmlFor="rsvp-guest-name"
                        className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
                      >
                        Full Name <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="rsvp-guest-name"
                        name="guestName"
                        type="text"
                        required
                        minLength={2}
                        maxLength={120}
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        placeholder="Aarav Sharma"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="rsvp-guest-email"
                        className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
                      >
                        Email Address <span className="text-rose-600">*</span>
                      </label>
                      <input
                        id="rsvp-guest-email"
                        name="guestEmail"
                        type="email"
                        required
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        placeholder="aarav@example.com"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
                      />
                    </div>

                    {event.publicModules.customQuestions.map((question) => (
                      <div key={question.key}>
                        <label
                          htmlFor={`rsvp-q-${question.key}`}
                          className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
                        >
                          {question.label}{" "}
                          {question.required ? (
                            <span className="text-rose-600">*</span>
                          ) : null}
                        </label>
                        <input
                          id={`rsvp-q-${question.key}`}
                          name={`custom_${question.key}`}
                          type="text"
                          required={question.required}
                          maxLength={1000}
                          value={customAnswers[question.key] ?? ""}
                          onChange={(e) =>
                            setCustomAnswers((prev) => ({
                              ...prev,
                              [question.key]: e.target.value,
                            }))
                          }
                          placeholder={question.placeholder ?? "Your response"}
                          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
                        />
                      </div>
                    ))}

                    {formError ? (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
                      >
                        {formError}
                      </div>
                    ) : null}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold shadow-xs transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
                      style={{
                        backgroundColor: safeAccent,
                        color: contrastText,
                      }}
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Generating Pass...
                        </>
                      ) : isFull ? (
                        "Join Waitlist & Get Pass Code"
                      ) : event.requireApproval ? (
                        "Request Seat & Get Pass"
                      ) : (
                        "Confirm RSVP & Get QR Pass"
                      )}
                    </button>

                    <p className="text-center text-xs text-slate-500">
                      Already registered? Enter the same email to retrieve your
                      existing QR pass.
                    </p>
                  </form>
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      <footer className="mt-12 border-t border-slate-200 bg-white py-6 print:hidden">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <span className="font-semibold text-slate-700">{event.title}</span>
          <span>
            {event.venueName} · {event.venueAddress}
          </span>
        </div>
      </footer>
    </div>
  );
}
