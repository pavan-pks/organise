import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  ArrowRight,
  Building2,
  Calendar,
  ExternalLink,
  MapPin,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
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
      agentAuditLog: events.agentAuditLog,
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

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-6 lg:px-8">
      <WarRoomCreator venues={userVenues} />

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-950">
              Your Events
            </h2>
            <p className="text-xs text-slate-500">
              Manage run-of-show schedules, INR budget tracking, checklists, and
              QR guest check-in.
            </p>
          </div>
          <Link
            href="/venues"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Manage Venues ({userVenues.length})</span>
          </Link>
        </div>

        {organizerEvents.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-sm font-semibold text-slate-900">
              No events planned yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Pick one of the 1-click Demo Presets above and launch the 3-Agent
              War Room to create your first event.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {organizerEvents.map((evt) => {
              const audit = evt.agentAuditLog;
              return (
                <article
                  key={evt.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs transition-colors hover:border-slate-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-blue-700">
                        {evt.eventType}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums">
                        <ShieldCheck className="h-3 w-3" />
                        {audit?.iterationsRun ?? 1} iter ·{" "}
                        {audit?.fixedItemCount ?? 0} fixed
                      </span>
                    </div>

                    <h3 className="mt-3 text-base font-bold text-slate-950">
                      {evt.title}
                    </h3>

                    <dl className="mt-4 space-y-2 text-xs text-slate-600">
                      <div className="flex items-center gap-2">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <dt className="sr-only">Venue</dt>
                        <dd className="truncate font-medium text-slate-800">
                          {evt.venueName}
                        </dd>
                      </div>
                      <div className="flex items-center gap-2">
                        <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <dt className="sr-only">Date and Time</dt>
                        <dd className="tabular-nums">
                          {formatEventWindow(evt.startTime, evt.endTime)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-1.5">
                          <Wallet className="h-3.5 w-3.5 text-slate-400" />
                          <span className="font-semibold text-slate-900 tabular-nums">
                            {formatINR(evt.totalBudget)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                          <span className="font-semibold text-slate-900 tabular-nums">
                            {evt.approvedCount} / {evt.seatLimit} seats
                          </span>
                        </div>
                      </div>
                    </dl>
                  </div>

                  <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4">
                    <Link
                      href={`/events/${evt.id}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
                    >
                      <span>Open Workspace</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href={`/e/${evt.slug}`}
                      target="_blank"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                      title="Open White-Label Public Microsite"
                    >
                      <span>Microsite</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
