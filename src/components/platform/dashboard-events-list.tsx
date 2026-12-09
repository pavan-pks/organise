"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  Calendar,
  ExternalLink,
  MapPin,
  Search,
  Users,
  Wallet,
} from "lucide-react";
import { formatEventWindow, formatINR } from "@/lib/format";

export interface DashboardEventCardData {
  id: number;
  slug: string;
  title: string;
  eventType: string;
  startTime: string;
  endTime: string;
  totalBudget: number;
  seatLimit: number;
  requireApproval: boolean;
  venueName: string;
  approvedCount: number;
}

interface DashboardEventsListProps {
  events: DashboardEventCardData[];
}

const FILTER_TYPES = [
  { value: "all", label: "All" },
  { value: "hackathon", label: "Hackathon" },
  { value: "workshop", label: "Workshop" },
  { value: "conference", label: "Conference" },
  { value: "party", label: "Party" },
] as const;

export function DashboardEventsList({ events }: DashboardEventsListProps) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((evt) => {
      if (typeFilter !== "all" && evt.eventType !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        evt.title.toLowerCase().includes(q) ||
        evt.venueName.toLowerCase().includes(q)
      );
    });
  }, [events, query, typeFilter]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-base font-semibold text-ink">
            Your events
          </h2>
          <span className="fig text-xs text-muted">
            {filteredEvents.length} of {events.length}
          </span>
        </div>

        {events.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by title or venue"
                aria-label="Filter events"
                className="min-h-8 w-48 rounded-[var(--radius-input)] border border-rule bg-cotton pr-2.5 pl-8 text-xs text-ink placeholder:text-muted focus:border-ink focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {FILTER_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTypeFilter(t.value)}
                  className={`min-h-8 rounded-[var(--radius-input)] border px-2.5 text-xs font-medium transition-colors duration-[var(--dur-micro)] ${
                    typeFilter === t.value
                      ? "border-ink bg-board text-board-type"
                      : "border-rule bg-cotton text-muted hover:text-ink"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {events.length === 0 ? (
        <div className="stock p-10 text-center">
          <p className="font-display text-base font-semibold text-ink">
            No events planned yet
          </p>
          <p className="mt-1 text-sm text-muted">
            Use the planner above to create your first event workspace.
          </p>
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="stock p-8 text-center">
          <p className="text-sm font-medium text-ink">
            No matching events found
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setTypeFilter("all");
            }}
            className="btn-card mt-3 min-h-8 px-3 text-xs"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {filteredEvents.map((evt) => (
            <article
              key={evt.id}
              className="stock flex flex-col justify-between p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center rounded-[var(--radius-input)] border border-rule bg-paper-2 px-2 py-0.5 text-xs font-medium capitalize text-ink-2">
                    {evt.eventType}
                  </span>
                  <span className="coral-seal text-xs">
                    {evt.requireApproval ? "Approval required" : "Instant pass"}
                  </span>
                </div>

                <h3 className="mt-3 font-display text-base font-semibold text-ink">
                  {evt.title}
                </h3>

                <dl className="mt-3.5 space-y-2 text-xs text-muted">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                    <dt className="sr-only">Venue</dt>
                    <dd className="truncate font-medium text-ink-2">
                      {evt.venueName}
                    </dd>
                  </div>
                  <div className="flex items-center gap-2">
                    <Calendar className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                    <dt className="sr-only">Date and Time</dt>
                    <dd className="fig">
                      {formatEventWindow(evt.startTime, evt.endTime)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between border-t border-rule pt-3">
                    <div className="flex items-center gap-1.5">
                      <Wallet className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span className="fig text-xs font-semibold text-ink">
                        {formatINR(evt.totalBudget)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span className="fig text-xs font-semibold text-ink">
                        {evt.approvedCount} / {evt.seatLimit} seats
                      </span>
                    </div>
                  </div>
                </dl>
              </div>

              <div className="mt-4 flex items-center gap-2 border-t border-rule pt-3.5">
                <Link
                  href={`/events/${evt.id}`}
                  className="btn-ink min-h-9 flex-1 px-3 text-xs"
                >
                  <span>Open workspace</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href={`/e/${evt.slug}`}
                  target="_blank"
                  className="btn-card min-h-9 px-3 text-xs"
                  title="Open public guest microsite"
                >
                  <span>Guest page</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
