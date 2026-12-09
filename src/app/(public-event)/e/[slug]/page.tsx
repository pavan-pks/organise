import { and, asc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  MicrositeView,
  type MicrositeEventData,
} from "@/components/public-event/microsite-view";
import { getDb, isDatabaseConfigured } from "@/db";
import { events, registrations, scheduleItems, venues } from "@/db/schema";

export const dynamic = "force-dynamic";

interface PublicEventPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: PublicEventPageProps): Promise<Metadata> {
  if (!isDatabaseConfigured()) {
    return { title: "Event Details" };
  }

  const { slug } = await params;
  const db = getDb();

  const [eventMeta] = await db
    .select({
      title: events.title,
      publicModules: events.publicModules,
    })
    .from(events)
    .where(eq(events.slug, slug))
    .limit(1);

  if (!eventMeta) {
    return { title: "Event Not Found" };
  }

  return {
    title: eventMeta.title,
    description: eventMeta.publicModules.tagline,
  };
}

export default async function PublicEventPage({
  params,
}: PublicEventPageProps) {
  if (!isDatabaseConfigured()) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center px-4 py-12">
        <div className="w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <h1 className="text-xl font-bold text-slate-950">
            Event Temporarily Unavailable
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            This event page cannot be loaded right now. Please try again later.
          </p>
        </div>
      </main>
    );
  }

  const { slug } = await params;
  const db = getDb();

  const [eventRow] = await db
    .select({
      id: events.id,
      slug: events.slug,
      title: events.title,
      eventType: events.eventType,
      startTime: events.startTime,
      endTime: events.endTime,
      seatLimit: events.seatLimit,
      requireApproval: events.requireApproval,
      publicModules: events.publicModules,
      venueName: venues.name,
      venueAddress: venues.address,
    })
    .from(events)
    .innerJoin(venues, eq(events.venueId, venues.id))
    .where(eq(events.slug, slug))
    .limit(1);

  if (!eventRow) {
    notFound();
  }

  const [publicScheduleRows, approvedCountRows] = await Promise.all([
    db
      .select({
        id: scheduleItems.id,
        startTime: scheduleItems.startTime,
        endTime: scheduleItems.endTime,
        activity: scheduleItems.activity,
        owner: scheduleItems.owner,
      })
      .from(scheduleItems)
      .where(eq(scheduleItems.eventId, eventRow.id))
      .orderBy(asc(scheduleItems.startTime)),
    db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, eventRow.id),
          eq(registrations.status, "APPROVED"),
        ),
      ),
  ]);

  const approvedCount = Number(approvedCountRows[0]?.count ?? 0);

  const eventData: MicrositeEventData = {
    slug: eventRow.slug,
    title: eventRow.title,
    eventType: eventRow.eventType,
    startTime: eventRow.startTime.toISOString(),
    endTime: eventRow.endTime.toISOString(),
    seatLimit: eventRow.seatLimit,
    requireApproval: eventRow.requireApproval,
    approvedCount,
    venueName: eventRow.venueName,
    venueAddress: eventRow.venueAddress,
    publicModules: eventRow.publicModules,
    scheduleItems: publicScheduleRows.map((item) => ({
      id: item.id,
      startTime: item.startTime.toISOString(),
      endTime: item.endTime.toISOString(),
      activity: item.activity,
      owner: item.owner,
    })),
  };

  return <MicrositeView event={eventData} />;
}
