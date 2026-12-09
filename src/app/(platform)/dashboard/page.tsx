import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import { Building2 } from "lucide-react";
import {
  DashboardEventsList,
  type DashboardEventCardData,
} from "@/components/platform/dashboard-events-list";
import {
  EventsCalendar,
  type CalendarEventItem,
} from "@/components/platform/events-calendar";
import { WarRoomCreator } from "@/components/platform/war-room-creator";
import { getDb } from "@/db";
import { events, registrations, venues } from "@/db/schema";
import { getSessionUser } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }

  const db = getDb();

  const userVenues = await db
    .select({
      id: venues.id,
      name: venues.name,
      address: venues.address,
      capacity: venues.capacity,
      amenities: venues.amenities,
    })
    .from(venues)
    .where(eq(venues.userId, user.userId))
    .orderBy(venues.id);

  const organizerEvents = await db
    .select({
      id: events.id,
      slug: events.slug,
      title: events.title,
      eventType: events.eventType,
      startTime: events.startTime,
      endTime: events.endTime,
      totalBudget: events.totalBudget,
      seatLimit: events.seatLimit,
      requireApproval: events.requireApproval,
      venueName: venues.name,
      approvedCount: sql<number>`coalesce((
        select count(*)::int
        from ${registrations} r
        where r.event_id = ${events.id} and r.status = 'APPROVED'
      ), 0)::int`,
    })
    .from(events)
    .innerJoin(venues, and(eq(events.venueId, venues.id)))
    .where(eq(events.userId, user.userId))
    .orderBy(desc(events.createdAt));

  const cardEvents: DashboardEventCardData[] = organizerEvents.map((evt) => ({
    id: evt.id,
    slug: evt.slug,
    title: evt.title,
    eventType: evt.eventType,
    startTime: evt.startTime.toISOString(),
    endTime: evt.endTime.toISOString(),
    totalBudget: evt.totalBudget,
    seatLimit: evt.seatLimit,
    requireApproval: evt.requireApproval,
    venueName: evt.venueName,
    approvedCount: evt.approvedCount,
  }));

  const calendarEvents: CalendarEventItem[] = cardEvents.map((evt) => ({
    id: evt.id,
    slug: evt.slug,
    title: evt.title,
    eventType: evt.eventType,
    startTime: evt.startTime,
    endTime: evt.endTime,
    venueName: evt.venueName,
  }));

  return (
    <div className="container py-8 lg:py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">
            Events
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            Plan schedules, track INR budgets, and manage guest check-in.
          </p>
        </div>
        <Link href="/venues" className="btn-card min-h-9 px-3.5 text-sm">
          <Building2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          <span>Venues ({userVenues.length})</span>
        </Link>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-12">
        {/* Left: Planner + Searchable Event List */}
        <div className="space-y-8 lg:col-span-8">
          <WarRoomCreator
            venues={userVenues}
            defaultOpen={organizerEvents.length === 0}
          />

          <DashboardEventsList events={cardEvents} />
        </div>

        {/* Right: Monthly Events Calendar */}
        <div className="lg:sticky lg:top-24 lg:col-span-4">
          <EventsCalendar events={calendarEvents} />
        </div>
      </div>
    </div>
  );
}
