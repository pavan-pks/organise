import { notFound, redirect } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { EventWorkspace } from "@/components/platform/event-workspace";
import { getDb } from "@/db";
import {
  budgetItems,
  checklistItems,
  events,
  registrations,
  scheduleItems,
  venues,
} from "@/db/schema";
import { getSessionUser } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export default async function EventWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }

  const { id } = await params;
  const eventId = Number(id);
  if (!Number.isInteger(eventId) || eventId <= 0) {
    notFound();
  }

  const db = getDb();
  const [eventRow] = await db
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
      venueId: venues.id,
      venueName: venues.name,
      venueAddress: venues.address,
      venueCapacity: venues.capacity,
    })
    .from(events)
    .innerJoin(venues, eq(events.venueId, venues.id))
    .where(and(eq(events.id, eventId), eq(events.userId, user.userId)))
    .limit(1);

  if (!eventRow) {
    notFound();
  }

  const [scheduleRows, budgetRows, checklistRows, registrationRows] =
    await Promise.all([
      db
        .select({
          id: scheduleItems.id,
          startTime: scheduleItems.startTime,
          endTime: scheduleItems.endTime,
          activity: scheduleItems.activity,
          owner: scheduleItems.owner,
          wasFixedByCritic: scheduleItems.wasFixedByCritic,
        })
        .from(scheduleItems)
        .where(eq(scheduleItems.eventId, eventRow.id))
        .orderBy(asc(scheduleItems.startTime)),
      db
        .select({
          id: budgetItems.id,
          category: budgetItems.category,
          itemName: budgetItems.itemName,
          plannedAmount: budgetItems.plannedAmount,
          actualSpent: budgetItems.actualSpent,
          wasFixedByCritic: budgetItems.wasFixedByCritic,
        })
        .from(budgetItems)
        .where(eq(budgetItems.eventId, eventRow.id))
        .orderBy(asc(budgetItems.id)),
      db
        .select({
          id: checklistItems.id,
          task: checklistItems.task,
          timelineGroup: checklistItems.timelineGroup,
          isCompleted: checklistItems.isCompleted,
        })
        .from(checklistItems)
        .where(eq(checklistItems.eventId, eventRow.id))
        .orderBy(asc(checklistItems.id)),
      db
        .select({
          id: registrations.id,
          guestName: registrations.guestName,
          guestEmail: registrations.guestEmail,
          customAnswers: registrations.customAnswers,
          status: registrations.status,
          ticketCode: registrations.ticketCode,
          checkedInAt: registrations.checkedInAt,
          createdAt: registrations.createdAt,
        })
        .from(registrations)
        .where(eq(registrations.eventId, eventRow.id))
        .orderBy(desc(registrations.createdAt)),
    ]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <EventWorkspace
        event={{
          id: eventRow.id,
          slug: eventRow.slug,
          title: eventRow.title,
          eventType: eventRow.eventType,
          startTime: eventRow.startTime.toISOString(),
          endTime: eventRow.endTime.toISOString(),
          totalBudget: eventRow.totalBudget,
          seatLimit: eventRow.seatLimit,
          requireApproval: eventRow.requireApproval,
          agentAuditLog: eventRow.agentAuditLog,
          venue: {
            id: eventRow.venueId,
            name: eventRow.venueName,
            address: eventRow.venueAddress,
            capacity: eventRow.venueCapacity,
          },
        }}
        scheduleItems={scheduleRows.map((s) => ({
          id: s.id,
          startTime: s.startTime.toISOString(),
          endTime: s.endTime.toISOString(),
          activity: s.activity,
          owner: s.owner,
          wasFixedByCritic: s.wasFixedByCritic,
        }))}
        budgetItems={budgetRows}
        checklistItems={checklistRows}
        registrations={registrationRows.map((r) => ({
          id: r.id,
          guestName: r.guestName,
          guestEmail: r.guestEmail,
          customAnswers: r.customAnswers,
          status: r.status,
          ticketCode: r.ticketCode,
          checkedInAt: r.checkedInAt ? r.checkedInAt.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
