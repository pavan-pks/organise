import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  ArrowRight,
  Building2,
  Calendar,
  ExternalLink,
  MapPin,
  Users,
  Wallet,
} from "lucide-react";
import {
  EventsCalendar,
  type CalendarEventItem,
} from "@/components/platform/events-calendar";
import { WarRoomCreator } from "@/components/platform/war-room-creator";
import { getDb } from "@/db";
import { events, registrations, venues } from "@/db/schema";
import { getSessionUser } from "@/lib/auth-session";
import { formatEventWindow, formatINR } from "@/lib/format";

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

  const calendarEvents: CalendarEventItem[] = organizerEvents.map((evt) => ({
    id: evt.id,
    slug: evt.slug,
    title: evt.title,
    eventType: evt.eventType,
    startTime: evt.startTime.toISOString(),
    endTime: evt.endTime.toISOString(),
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
        {/* Left: Planner + Event List */}
        <div className="space-y-8 lg:col-span-8">
          <WarRoomCreator
            venues={userVenues}
            defaultOpen={organizerEvents.length === 0}
          />

          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-ink">
                Your events
              </h2>
              <span className="fig text-xs text-muted">
                {organizerEvents.length} total
              </span>
            </div>

            {organizerEvents.length === 0 ? (
              <div className="stock p-10 text-center">
                <p className="font-display text-base font-semibold text-ink">
                  No events planned yet
                </p>
                <p className="mt-1 text-sm text-muted">
                  Use the planner above to create your first event workspace.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {organizerEvents.map((evt) => (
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
        </div>

        {/* Right: Monthly Events Calendar */}
        <div className="lg:sticky lg:top-24 lg:col-span-4">
          <EventsCalendar events={calendarEvents} />
        </div>
      </div>
    </div>
  );
}
