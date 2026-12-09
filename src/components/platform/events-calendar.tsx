"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { formatTimeRange } from "@/lib/format";

export interface CalendarEventItem {
  id: number;
  slug: string;
  title: string;
  eventType: string;
  startTime: string;
  endTime: string;
  venueName: string;
}

interface EventsCalendarProps {
  events: CalendarEventItem[];
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function toDateKeyIST(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(date);
  return parts; // YYYY-MM-DD
}

function getInitialMonthDate(events: CalendarEventItem[]): Date {
  const now = new Date();
  const upcoming = events
    .map((e) => new Date(e.startTime))
    .filter((d) => !Number.isNaN(d.getTime()) && d >= now)
    .sort((a, b) => a.getTime() - b.getTime())[0];

  const target = upcoming ?? (events[0] ? new Date(events[0].startTime) : now);
  if (Number.isNaN(target.getTime())) {
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }
  return new Date(target.getFullYear(), target.getMonth(), 1);
}

export function EventsCalendar({ events }: EventsCalendarProps) {
  const [viewMonth, setViewMonth] = useState<Date>(() => getInitialMonthDate(events));
  const todayKey = useMemo(() => toDateKeyIST(new Date()), []);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(() => {
    const first = events[0] ? toDateKeyIST(events[0].startTime) : null;
    return first || toDateKeyIST(new Date());
  });

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const evt of events) {
      const key = toDateKeyIST(evt.startTime);
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(evt);
      map.set(key, list);
    }
    return map;
  }, [events]);

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(viewMonth);

  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    // Monday = 0, Sunday = 6
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{
      dateKey: string;
      dayNum: number;
      inMonth: boolean;
    }> = [];

    // Leading days from previous month
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      cells.push({
        dateKey: toDateKeyIST(d),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }

    // Current month days
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      cells.push({
        dateKey: toDateKeyIST(d),
        dayNum: day,
        inMonth: true,
      });
    }

    // Trailing days to complete 6 rows or 5 rows cleanly
    const remainder = cells.length % 7;
    if (remainder !== 0) {
      const needed = 7 - remainder;
      for (let i = 1; i <= needed; i++) {
        const d = new Date(year, month + 1, i);
        cells.push({
          dateKey: toDateKeyIST(d),
          dayNum: d.getDate(),
          inMonth: false,
        });
      }
    }

    return cells;
  }, [viewMonth]);

  const selectedDayEvents = selectedDayKey ? eventsByDate.get(selectedDayKey) ?? [] : [];

  const goPrevMonth = () => {
    setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const goNextMonth = () => {
    setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const goToday = () => {
    const now = new Date();
    setViewMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDayKey(todayKey);
  };

  const selectedDateLabel = selectedDayKey
    ? new Intl.DateTimeFormat("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
      }).format(new Date(`${selectedDayKey}T12:00:00+05:30`))
    : "Selected day";

  return (
    <aside className="stock p-5">
      <div className="flex items-center justify-between gap-2 border-b border-rule pb-3.5">
        <div className="flex items-center gap-2">
          <CalendarIcon className="h-4 w-4 text-muted" strokeWidth={1.5} />
          <h2 className="font-display text-sm font-semibold text-ink">
            {monthLabel}
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={goToday}
            className="rounded-[var(--radius-input)] border border-rule px-2 py-1 text-xs font-medium text-muted transition-colors duration-[var(--dur-micro)] hover:bg-paper-2 hover:text-ink"
          >
            Today
          </button>
          <button
            type="button"
            onClick={goPrevMonth}
            aria-label="Previous month"
            className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-input)] border border-rule text-ink transition-colors duration-[var(--dur-micro)] hover:bg-paper-2"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={goNextMonth}
            aria-label="Next month"
            className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-input)] border border-rule text-ink transition-colors duration-[var(--dur-micro)] hover:bg-paper-2"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Weekday header */}
      <div className="mt-3 grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1 text-xs font-medium text-muted">
            {day}
          </div>
        ))}
      </div>

      {/* Days grid */}
      <div className="mt-1 grid grid-cols-7 gap-1">
        {calendarDays.map((cell) => {
          const dayEvents = eventsByDate.get(cell.dateKey) ?? [];
          const hasEvents = dayEvents.length > 0;
          const isToday = cell.dateKey === todayKey;
          const isSelected = cell.dateKey === selectedDayKey;

          return (
            <button
              key={cell.dateKey}
              type="button"
              onClick={() => setSelectedDayKey(cell.dateKey)}
              aria-label={`${cell.dateKey}${hasEvents ? `, ${dayEvents.length} event(s)` : ""}`}
              className={`fig relative flex h-9 flex-col items-center justify-center rounded-[var(--radius-input)] text-xs transition-colors duration-[var(--dur-micro)] ${
                isSelected
                  ? "bg-board font-semibold text-board-type"
                  : isToday
                    ? "border border-ink bg-band-butter font-semibold text-ink"
                    : cell.inMonth
                      ? hasEvents
                        ? "bg-band-mint/70 font-semibold text-ink hover:bg-band-mint"
                        : "text-ink hover:bg-paper-2"
                      : "text-muted/50 hover:bg-paper-2/50"
              }`}
            >
              <span>{cell.dayNum}</span>
              {hasEvents ? (
                <span
                  className={`mt-0.5 h-1 w-1 rounded-full ${
                    isSelected ? "bg-accent" : "bg-accent-2"
                  }`}
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Selected Day Events */}
      <div className="mt-4 border-t border-rule pt-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-ink">{selectedDateLabel}</p>
          <span className="fig text-xs text-muted">
            {selectedDayEvents.length} event{selectedDayEvents.length === 1 ? "" : "s"}
          </span>
        </div>

        {selectedDayEvents.length === 0 ? (
          <p className="mt-2 text-xs text-muted">
            No events scheduled on this date.
          </p>
        ) : (
          <div className="mt-2.5 space-y-2">
            {selectedDayEvents.map((evt) => (
              <Link
                key={evt.id}
                href={`/events/${evt.id}`}
                className="block rounded-[var(--radius-input)] border border-rule bg-paper p-3 transition-colors duration-[var(--dur-micro)] hover:border-ink"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">{evt.title}</p>
                  <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
                </div>
                <p className="fig mt-1 text-xs text-muted">
                  {formatTimeRange(evt.startTime, evt.endTime)}
                </p>
                <p className="mt-0.5 truncate text-xs text-ink-2">
                  {evt.venueName}
                </p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
