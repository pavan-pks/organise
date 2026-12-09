"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, getNeonSql } from "@/db";
import {
  budgetItems,
  checklistItems,
  events,
  registrations,
  scheduleItems,
} from "@/db/schema";
import { requireSessionUser } from "@/lib/auth-session";

export type RegistrationStatus = "PENDING" | "APPROVED" | "REJECTED" | "WAITLIST";

export interface SqlStatement {
  query: string;
  params: unknown[];
}

export interface ApproveRegistrationExecutor {
  runTransaction(
    statements: [SqlStatement, SqlStatement],
  ): Promise<[Array<Record<string, unknown>>, Array<Record<string, unknown>>]>;
}

export interface CheckInExecutor {
  verifyEventOwner(eventId: number, userId: number): Promise<boolean>;
  atomicCheckIn(
    eventId: number,
    ticketCode: string,
  ): Promise<{ id: number; guestName: string; checkedInAt: Date } | null>;
  findRegistrationByTicket(
    eventId: number,
    ticketCode: string,
  ): Promise<{
    id: number;
    guestName: string;
    status: RegistrationStatus;
    checkedInAt: Date | null;
  } | null>;
}

export interface EventMutationExecutor {
  verifyEventOwner(eventId: number, userId: number): Promise<boolean>;
  updateBudgetActualSpend(
    eventId: number,
    budgetItemId: number,
    actualSpent: number,
  ): Promise<{ id: number; actualSpent: number } | null>;
  toggleChecklistItem(
    eventId: number,
    checklistItemId: number,
    isCompleted: boolean,
  ): Promise<{ id: number; isCompleted: boolean } | null>;
  updateRegistrationStatusNonApproval(
    eventId: number,
    registrationId: number,
    status: "REJECTED" | "WAITLIST",
  ): Promise<{ id: number; status: RegistrationStatus } | null>;
  deleteEventForUser(eventId: number, userId: number): Promise<boolean>;
}

export type UpdateBudgetActualSpendInput = {
  eventId: number;
  budgetItemId: number;
  actualSpent: number;
};

export type ToggleChecklistItemInput = {
  eventId: number;
  checklistItemId: number;
  isCompleted: boolean;
};

export type UpdateRegistrationStatusInput = {
  eventId: number;
  registrationId: number;
  status: "APPROVED" | "REJECTED" | "WAITLIST";
};

export type CheckInGuestInput = {
  eventId: number;
  ticketCode: string;
};

export type DeleteEventInput = {
  eventId: number;
};

export type BudgetUpdateResult =
  | { ok: true; budgetItem: { id: number; actualSpent: number } }
  | { ok: false; error: string };

export type ChecklistToggleResult =
  | { ok: true; checklistItem: { id: number; isCompleted: boolean } }
  | { ok: false; error: string };

export type RegistrationStatusResult =
  | { ok: true; registration: { id: number; status: RegistrationStatus } }
  | { ok: false; error: string };

export type CheckInGuestResult =
  | {
      ok: true;
      registration: { id: number; guestName: string; checkedInAt: Date };
    }
  | {
      ok: false;
      code:
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "ALREADY_CHECKED_IN"
        | "NOT_APPROVED";
      error: string;
      checkedInAt?: Date;
    };

export type DeleteEventResult =
  | { ok: true; deletedId: number }
  | { ok: false; error: string };

const BudgetActualSpendSchema = z.object({
  eventId: z.coerce.number().int().positive("Invalid event ID."),
  budgetItemId: z.coerce.number().int().positive("Invalid budget item ID."),
  actualSpent: z.coerce
    .number()
    .int("Actual spend must be a whole rupee integer.")
    .min(0, "Actual spend cannot be negative.")
    .max(1_000_000_000, "Actual spend exceeds maximum allowed value."),
});

const ChecklistToggleSchema = z.object({
  eventId: z.coerce.number().int().positive("Invalid event ID."),
  checklistItemId: z.coerce
    .number()
    .int()
    .positive("Invalid checklist item ID."),
  isCompleted: z.boolean(),
});

const RegistrationStatusSchema = z.object({
  eventId: z.coerce.number().int().positive("Invalid event ID."),
  registrationId: z.coerce.number().int().positive("Invalid registration ID."),
  status: z.enum(["APPROVED", "REJECTED", "WAITLIST"]),
});

const ApproveRegistrationSchema = z.object({
  eventId: z.coerce.number().int().positive("Invalid event ID."),
  userId: z.coerce.number().int().positive("Invalid user ID."),
  registrationId: z.coerce.number().int().positive("Invalid registration ID."),
});

const CheckInGuestSchema = z.object({
  eventId: z.coerce.number().int().positive("Invalid event ID."),
  userId: z.coerce.number().int().positive("Invalid user ID."),
  ticketCode: z
    .string()
    .trim()
    .min(3, "Ticket code is required.")
    .max(64, "Ticket code is too long."),
});

const DeleteEventSchema = z.object({
  eventId: z.coerce.number().int().positive("Invalid event ID."),
});

function safeRevalidateEvent(eventId: number): void {
  try {
    revalidatePath(`/events/${eventId}`);
    revalidatePath("/dashboard");
  } catch {
    // No-op when executed outside a Next.js request context.
  }
}

function createDrizzleEventExecutor(): EventMutationExecutor {
  const db = getDb();

  return {
    async verifyEventOwner(eventId, userId) {
      const [row] = await db
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.id, eventId), eq(events.userId, userId)))
        .limit(1);

      return Boolean(row);
    },

    async updateBudgetActualSpend(eventId, budgetItemId, actualSpent) {
      const [updated] = await db
        .update(budgetItems)
        .set({ actualSpent })
        .where(
          and(
            eq(budgetItems.id, budgetItemId),
            eq(budgetItems.eventId, eventId),
          ),
        )
        .returning({
          id: budgetItems.id,
          actualSpent: budgetItems.actualSpent,
        });

      return updated ?? null;
    },

    async toggleChecklistItem(eventId, checklistItemId, isCompleted) {
      const [updated] = await db
        .update(checklistItems)
        .set({ isCompleted })
        .where(
          and(
            eq(checklistItems.id, checklistItemId),
            eq(checklistItems.eventId, eventId),
          ),
        )
        .returning({
          id: checklistItems.id,
          isCompleted: checklistItems.isCompleted,
        });

      return updated ?? null;
    },

    async updateRegistrationStatusNonApproval(eventId, registrationId, status) {
      const [updated] = await db
        .update(registrations)
        .set({ status })
        .where(
          and(
            eq(registrations.id, registrationId),
            eq(registrations.eventId, eventId),
          ),
        )
        .returning({
          id: registrations.id,
          status: registrations.status,
        });

      return updated ?? null;
    },

    async deleteEventForUser(eventId, userId) {
      const deleted = await db
        .delete(events)
        .where(and(eq(events.id, eventId), eq(events.userId, userId)))
        .returning({ id: events.id });

      return deleted.length > 0;
    },
  };
}

function createNeonApproveExecutor(): ApproveRegistrationExecutor {
  const neonSql = getNeonSql();

  return {
    async runTransaction(statements) {
      const results = await neonSql.transaction((txn) => [
        txn.query(statements[0].query, statements[0].params),
        txn.query(statements[1].query, statements[1].params),
      ]);

      return [results[0] ?? [], results[1] ?? []];
    },
  };
}

function createDrizzleCheckInExecutor(): CheckInExecutor {
  const db = getDb();

  return {
    async verifyEventOwner(eventId, userId) {
      const [row] = await db
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.id, eventId), eq(events.userId, userId)))
        .limit(1);

      return Boolean(row);
    },

    async atomicCheckIn(eventId, ticketCode) {
      const [updated] = await db
        .update(registrations)
        .set({ checkedInAt: sql`NOW()` })
        .where(
          and(
            eq(registrations.eventId, eventId),
            eq(registrations.ticketCode, ticketCode),
            eq(registrations.status, "APPROVED"),
            isNull(registrations.checkedInAt),
          ),
        )
        .returning({
          id: registrations.id,
          guestName: registrations.guestName,
          checkedInAt: registrations.checkedInAt,
        });

      if (!updated || !updated.checkedInAt) {
        return null;
      }

      return {
        id: updated.id,
        guestName: updated.guestName,
        checkedInAt: updated.checkedInAt,
      };
    },

    async findRegistrationByTicket(eventId, ticketCode) {
      const [found] = await db
        .select({
          id: registrations.id,
          guestName: registrations.guestName,
          status: registrations.status,
          checkedInAt: registrations.checkedInAt,
        })
        .from(registrations)
        .where(
          and(
            eq(registrations.eventId, eventId),
            eq(registrations.ticketCode, ticketCode),
          ),
        )
        .limit(1);

      return found ?? null;
    },
  };
}

export async function executeUpdateBudgetActualSpend(
  executor: EventMutationExecutor,
  userId: number,
  input: UpdateBudgetActualSpendInput,
): Promise<BudgetUpdateResult> {
  const parsed = BudgetActualSpendSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid budget update input.",
    };
  }

  const isOwner = await executor.verifyEventOwner(parsed.data.eventId, userId);
  if (!isOwner) {
    return { ok: false, error: "Event not found." };
  }

  const updated = await executor.updateBudgetActualSpend(
    parsed.data.eventId,
    parsed.data.budgetItemId,
    parsed.data.actualSpent,
  );
  if (!updated) {
    return { ok: false, error: "Budget item not found." };
  }

  return { ok: true, budgetItem: updated };
}

export async function executeToggleChecklistItem(
  executor: EventMutationExecutor,
  userId: number,
  input: ToggleChecklistItemInput,
): Promise<ChecklistToggleResult> {
  const parsed = ChecklistToggleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid checklist toggle input.",
    };
  }

  const isOwner = await executor.verifyEventOwner(parsed.data.eventId, userId);
  if (!isOwner) {
    return { ok: false, error: "Event not found." };
  }

  const updated = await executor.toggleChecklistItem(
    parsed.data.eventId,
    parsed.data.checklistItemId,
    parsed.data.isCompleted,
  );
  if (!updated) {
    return { ok: false, error: "Checklist item not found." };
  }

  return { ok: true, checklistItem: updated };
}

export async function executeApproveRegistration(
  executor: ApproveRegistrationExecutor,
  input: { eventId: number; userId: number; registrationId: number },
): Promise<RegistrationStatusResult> {
  const parsed = ApproveRegistrationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid approval parameters.",
    };
  }

  const { eventId, userId, registrationId } = parsed.data;

  // Two-statement non-interactive transaction for neon-http READ COMMITTED:
  // Statement 1 acquires FOR UPDATE row lock on the owned event.
  // Statement 2 obtains a fresh snapshot after the lock is held to check seat_limit.
  const stmt1: SqlStatement = {
    query: `SELECT id FROM events WHERE id = $1 AND user_id = $2 FOR UPDATE`,
    params: [eventId, userId],
  };

  const stmt2: SqlStatement = {
    query: `UPDATE registrations
SET status = 'APPROVED'
WHERE id = $1
  AND event_id = $2
  AND (
    SELECT count(*)::int
    FROM registrations r
    WHERE r.event_id = $2
      AND r.status = 'APPROVED'
      AND r.id <> $1
  ) < (
    SELECT seat_limit
    FROM events
    WHERE id = $2
  )
RETURNING id, status`,
    params: [registrationId, eventId],
  };

  const [lockedRows, updatedRows] = await executor.runTransaction([
    stmt1,
    stmt2,
  ]);

  if (!lockedRows || lockedRows.length === 0) {
    return { ok: false, error: "Event not found." };
  }

  const updated = updatedRows?.[0];
  if (!updated) {
    return {
      ok: false,
      error: "Seat limit reached or registration not found.",
    };
  }

  return {
    ok: true,
    registration: {
      id: Number(updated.id),
      status: String(updated.status) as RegistrationStatus,
    },
  };
}

export async function executeCheckInGuest(
  executor: CheckInExecutor,
  input: { eventId: number; userId: number; ticketCode: string },
): Promise<CheckInGuestResult> {
  const parsed = CheckInGuestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Invalid ticket code.",
    };
  }

  const { eventId, userId } = parsed.data;
  const normalizedTicketCode = parsed.data.ticketCode.toUpperCase();

  const isOwner = await executor.verifyEventOwner(eventId, userId);
  if (!isOwner) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Event not found.",
    };
  }

  const checkedIn = await executor.atomicCheckIn(eventId, normalizedTicketCode);
  if (checkedIn) {
    return {
      ok: true,
      registration: checkedIn,
    };
  }

  const existing = await executor.findRegistrationByTicket(
    eventId,
    normalizedTicketCode,
  );
  if (!existing) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Ticket code not found for this event.",
    };
  }

  if (existing.checkedInAt) {
    return {
      ok: false,
      code: "ALREADY_CHECKED_IN",
      error: `${existing.guestName} is already checked in.`,
      checkedInAt: existing.checkedInAt,
    };
  }

  return {
    ok: false,
    code: "NOT_APPROVED",
    error: `Registration is ${existing.status}. Only APPROVED guests can check in.`,
  };
}

export async function executeDeleteEvent(
  executor: EventMutationExecutor,
  userId: number,
  input: DeleteEventInput,
): Promise<DeleteEventResult> {
  const parsed = DeleteEventSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid event ID.",
    };
  }

  const deleted = await executor.deleteEventForUser(
    parsed.data.eventId,
    userId,
  );
  if (!deleted) {
    return { ok: false, error: "Event not found." };
  }

  return { ok: true, deletedId: parsed.data.eventId };
}

export async function updateBudgetActualSpendAction(
  input: UpdateBudgetActualSpendInput,
): Promise<BudgetUpdateResult> {
  const session = await requireSessionUser();
  const result = await executeUpdateBudgetActualSpend(
    createDrizzleEventExecutor(),
    session.userId,
    input,
  );
  if (result.ok) {
    safeRevalidateEvent(input.eventId);
  }
  return result;
}

export async function toggleChecklistItemAction(
  input: ToggleChecklistItemInput,
): Promise<ChecklistToggleResult> {
  const session = await requireSessionUser();
  const result = await executeToggleChecklistItem(
    createDrizzleEventExecutor(),
    session.userId,
    input,
  );
  if (result.ok) {
    safeRevalidateEvent(input.eventId);
  }
  return result;
}

export async function updateRegistrationStatusAction(
  input: UpdateRegistrationStatusInput,
): Promise<RegistrationStatusResult> {
  const session = await requireSessionUser();
  const parsed = RegistrationStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Invalid registration status input.",
    };
  }

  let result: RegistrationStatusResult;

  if (parsed.data.status === "APPROVED") {
    result = await executeApproveRegistration(createNeonApproveExecutor(), {
      eventId: parsed.data.eventId,
      userId: session.userId,
      registrationId: parsed.data.registrationId,
    });
  } else {
    const eventExecutor = createDrizzleEventExecutor();
    const isOwner = await eventExecutor.verifyEventOwner(
      parsed.data.eventId,
      session.userId,
    );
    if (!isOwner) {
      return { ok: false, error: "Event not found." };
    }

    const updated = await eventExecutor.updateRegistrationStatusNonApproval(
      parsed.data.eventId,
      parsed.data.registrationId,
      parsed.data.status,
    );

    result = updated
      ? { ok: true, registration: updated }
      : { ok: false, error: "Registration not found." };
  }

  if (result.ok) {
    safeRevalidateEvent(parsed.data.eventId);
  }

  return result;
}

export async function checkInGuestAction(
  input: CheckInGuestInput,
): Promise<CheckInGuestResult> {
  const session = await requireSessionUser();
  const result = await executeCheckInGuest(createDrizzleCheckInExecutor(), {
    eventId: input.eventId,
    userId: session.userId,
    ticketCode: input.ticketCode,
  });
  if (result.ok) {
    safeRevalidateEvent(input.eventId);
  }
  return result;
}

export async function deleteEventAction(
  input: DeleteEventInput,
): Promise<DeleteEventResult> {
  const session = await requireSessionUser();
  const result = await executeDeleteEvent(
    createDrizzleEventExecutor(),
    session.userId,
    input,
  );
  if (result.ok) {
    safeRevalidateEvent(input.eventId);
  }
  return result;
}

const AddScheduleItemSchema = z.object({
  eventId: z.number().int().positive(),
  activity: z.string().trim().min(2).max(200),
  owner: z.string().trim().min(1).max(80),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
});

export async function addScheduleItemAction(input: {
  eventId: number;
  activity: string;
  owner: string;
  startTime: string;
  endTime: string;
}): Promise<
  | {
      ok: true;
      item: {
        id: number;
        startTime: string;
        endTime: string;
        activity: string;
        owner: string;
        wasFixedByCritic: boolean;
      };
    }
  | { ok: false; error: string }
> {
  const session = await requireSessionUser();
  const parsed = AddScheduleItemSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid schedule item.",
    };
  }

  const start = new Date(parsed.data.startTime);
  const end = new Date(parsed.data.endTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return { ok: false, error: "End time must be after start time." };
  }

  const db = getDb();
  const [evt] = await db
    .select({ id: events.id, startTime: events.startTime, endTime: events.endTime })
    .from(events)
    .where(and(eq(events.id, parsed.data.eventId), eq(events.userId, session.userId)))
    .limit(1);

  if (!evt) {
    return { ok: false, error: "Event not found." };
  }

  if (start < evt.startTime || end > evt.endTime) {
    return {
      ok: false,
      error: "Session must fall within the event start and end window.",
    };
  }

  const [created] = await db
    .insert(scheduleItems)
    .values({
      eventId: evt.id,
      activity: parsed.data.activity,
      owner: parsed.data.owner,
      startTime: start,
      endTime: end,
      wasFixedByCritic: false,
    })
    .returning({
      id: scheduleItems.id,
      startTime: scheduleItems.startTime,
      endTime: scheduleItems.endTime,
      activity: scheduleItems.activity,
      owner: scheduleItems.owner,
      wasFixedByCritic: scheduleItems.wasFixedByCritic,
    });

  if (!created) {
    return { ok: false, error: "Failed to add schedule session." };
  }

  safeRevalidateEvent(evt.id);
  return {
    ok: true,
    item: {
      id: created.id,
      startTime: created.startTime.toISOString(),
      endTime: created.endTime.toISOString(),
      activity: created.activity,
      owner: created.owner,
      wasFixedByCritic: created.wasFixedByCritic,
    },
  };
}

export async function deleteScheduleItemAction(input: {
  eventId: number;
  scheduleItemId: number;
}): Promise<{ ok: true; deletedId: number } | { ok: false; error: string }> {
  const session = await requireSessionUser();
  if (!Number.isInteger(input.eventId) || !Number.isInteger(input.scheduleItemId)) {
    return { ok: false, error: "Invalid schedule item identifier." };
  }

  const db = getDb();
  const [evt] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.id, input.eventId), eq(events.userId, session.userId)))
    .limit(1);

  if (!evt) {
    return { ok: false, error: "Event not found." };
  }

  const [deleted] = await db
    .delete(scheduleItems)
    .where(
      and(
        eq(scheduleItems.id, input.scheduleItemId),
        eq(scheduleItems.eventId, evt.id),
      ),
    )
    .returning({ id: scheduleItems.id });

  if (!deleted) {
    return { ok: false, error: "Schedule session not found." };
  }

  safeRevalidateEvent(evt.id);
  return { ok: true, deletedId: deleted.id };
}

const AddBudgetItemSchema = z.object({
  eventId: z.number().int().positive(),
  category: z.string().trim().min(2).max(80),
  itemName: z.string().trim().min(2).max(160),
  plannedAmount: z.number().int().nonnegative().max(100_000_000),
});

export async function addBudgetItemAction(input: {
  eventId: number;
  category: string;
  itemName: string;
  plannedAmount: number;
}): Promise<
  | {
      ok: true;
      item: {
        id: number;
        category: string;
        itemName: string;
        plannedAmount: number;
        actualSpent: number;
        wasFixedByCritic: boolean;
      };
    }
  | { ok: false; error: string }
> {
  const session = await requireSessionUser();
  const parsed = AddBudgetItemSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid budget item.",
    };
  }

  const db = getDb();
  const [evt] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.id, parsed.data.eventId), eq(events.userId, session.userId)))
    .limit(1);

  if (!evt) {
    return { ok: false, error: "Event not found." };
  }

  const [created] = await db
    .insert(budgetItems)
    .values({
      eventId: evt.id,
      category: parsed.data.category,
      itemName: parsed.data.itemName,
      plannedAmount: parsed.data.plannedAmount,
      actualSpent: 0,
      wasFixedByCritic: false,
    })
    .returning({
      id: budgetItems.id,
      category: budgetItems.category,
      itemName: budgetItems.itemName,
      plannedAmount: budgetItems.plannedAmount,
      actualSpent: budgetItems.actualSpent,
      wasFixedByCritic: budgetItems.wasFixedByCritic,
    });

  if (!created) {
    return { ok: false, error: "Failed to add budget item." };
  }

  safeRevalidateEvent(evt.id);
  return { ok: true, item: created };
}

const AddChecklistItemSchema = z.object({
  eventId: z.number().int().positive(),
  task: z.string().trim().min(2).max(240),
  timelineGroup: z.string().trim().min(2).max(80),
});

export async function addChecklistItemAction(input: {
  eventId: number;
  task: string;
  timelineGroup: string;
}): Promise<
  | {
      ok: true;
      item: {
        id: number;
        task: string;
        timelineGroup: string;
        isCompleted: boolean;
      };
    }
  | { ok: false; error: string }
> {
  const session = await requireSessionUser();
  const parsed = AddChecklistItemSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid checklist task.",
    };
  }

  const db = getDb();
  const [evt] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.id, parsed.data.eventId), eq(events.userId, session.userId)))
    .limit(1);

  if (!evt) {
    return { ok: false, error: "Event not found." };
  }

  const [created] = await db
    .insert(checklistItems)
    .values({
      eventId: evt.id,
      task: parsed.data.task,
      timelineGroup: parsed.data.timelineGroup,
      isCompleted: false,
    })
    .returning({
      id: checklistItems.id,
      task: checklistItems.task,
      timelineGroup: checklistItems.timelineGroup,
      isCompleted: checklistItems.isCompleted,
    });

  if (!created) {
    return { ok: false, error: "Failed to add checklist task." };
  }

  safeRevalidateEvent(evt.id);
  return { ok: true, item: created };
}
