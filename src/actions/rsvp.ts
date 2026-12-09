"use server";

import { and, eq, sql as drizzleSql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb, getNeonSql } from "@/db";
import { events, registrations } from "@/db/schema";

export type RsvpStatus = "PENDING" | "APPROVED" | "REJECTED" | "WAITLIST";

export interface RsvpRegistrationRecord {
  id: number;
  status: RsvpStatus;
  ticketCode: string;
  guestName: string;
  guestEmail: string;
}

export interface SubmitRsvpInput {
  slug: string;
  guestName: string;
  guestEmail: string;
  customAnswers?: Record<string, string>;
}

export interface RsvpSqlStatement {
  query: string;
  params: unknown[];
}

export interface RsvpBatchExecutor {
  runTransaction(
    statements: [RsvpSqlStatement, RsvpSqlStatement],
  ): Promise<[Array<Record<string, unknown>>, Array<Record<string, unknown>>]>;
  findExistingRegistration(
    eventId: number,
    guestEmail: string,
  ): Promise<RsvpRegistrationRecord | null>;
  findEventIdBySlug?: (slug: string) => Promise<number | null>;
}

export type SubmitRsvpResult =
  | {
      ok: true;
      alreadyRegistered: boolean;
      registration: RsvpRegistrationRecord;
    }
  | {
      ok: false;
      error: string;
    };

const SubmitRsvpSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1, "Event slug is required.")
    .max(120, "Invalid event slug."),
  guestName: z
    .string()
    .trim()
    .min(2, "Guest name must be at least 2 characters.")
    .max(120, "Guest name must be at most 120 characters."),
  guestEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address."),
  customAnswers: z
    .record(z.string(), z.string().max(1000))
    .optional()
    .default({}),
});

function getPgErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof err.code === "string") {
    return err.code;
  }
  if (err.cause && typeof err.cause.code === "string") {
    return err.cause.code;
  }
  return undefined;
}

function normalizeRegistrationRow(
  row: Record<string, unknown>,
): RsvpRegistrationRecord {
  const ticketCode =
    typeof row.ticket_code === "string"
      ? row.ticket_code
      : typeof row.ticketCode === "string"
        ? row.ticketCode
        : "";
  const guestName =
    typeof row.guest_name === "string"
      ? row.guest_name
      : typeof row.guestName === "string"
        ? row.guestName
        : "";
  const guestEmail =
    typeof row.guest_email === "string"
      ? row.guest_email
      : typeof row.guestEmail === "string"
        ? row.guestEmail
        : "";

  return {
    id: Number(row.id),
    status: String(row.status) as RsvpStatus,
    ticketCode,
    guestName,
    guestEmail,
  };
}

function safeRevalidatePublicEvent(slug: string): void {
  try {
    revalidatePath(`/e/${slug}`);
  } catch {
    // No-op when executed outside a Next.js request context.
  }
}

function createNeonRsvpExecutor(): RsvpBatchExecutor {
  const neonSql = getNeonSql();
  const db = getDb();

  return {
    async runTransaction(statements) {
      const results = await neonSql.transaction((txn) => [
        txn.query(statements[0].query, statements[0].params),
        txn.query(statements[1].query, statements[1].params),
      ]);

      return [results[0] ?? [], results[1] ?? []];
    },

    async findExistingRegistration(eventId, guestEmail) {
      const [existing] = await db
        .select({
          id: registrations.id,
          status: registrations.status,
          ticketCode: registrations.ticketCode,
          guestName: registrations.guestName,
          guestEmail: registrations.guestEmail,
        })
        .from(registrations)
        .where(
          and(
            eq(registrations.eventId, eventId),
            drizzleSql`lower(${registrations.guestEmail}) = lower(${guestEmail})`,
          ),
        )
        .limit(1);

      return existing ?? null;
    },

    async findEventIdBySlug(slug) {
      const [event] = await db
        .select({ id: events.id })
        .from(events)
        .where(eq(events.slug, slug))
        .limit(1);

      return event?.id ?? null;
    },
  };
}

export async function executeAtomicRsvp(
  executor: RsvpBatchExecutor,
  input: SubmitRsvpInput,
): Promise<SubmitRsvpResult> {
  const parsed = SubmitRsvpSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid RSVP input.",
    };
  }

  const { slug, guestName, guestEmail, customAnswers } = parsed.data;
  const ticketCode = `ORG-${nanoid(8).toUpperCase()}`;

  // Two-statement non-interactive transaction for neon-http READ COMMITTED:
  // Statement 1 locks the event row with FOR UPDATE.
  // Statement 2 evaluates post-lock approved count and duplicate email check in a fresh snapshot.
  const stmt1: RsvpSqlStatement = {
    query: `SELECT id, seat_limit, require_approval
FROM events
WHERE slug = $1
FOR UPDATE`,
    params: [slug],
  };

  const stmt2: RsvpSqlStatement = {
    query: `INSERT INTO registrations (event_id, guest_name, guest_email, custom_answers, status, ticket_code)
SELECT
  e.id,
  $2,
  lower($3),
  $4::jsonb,
  CASE
    WHEN (
      SELECT count(*)::int
      FROM registrations r
      WHERE r.event_id = e.id AND r.status = 'APPROVED'
    ) >= e.seat_limit THEN 'WAITLIST'::registration_status
    WHEN e.require_approval THEN 'PENDING'::registration_status
    ELSE 'APPROVED'::registration_status
  END,
  $5
FROM events e
WHERE e.slug = $1
  AND NOT EXISTS (
    SELECT 1
    FROM registrations r2
    WHERE r2.event_id = e.id AND lower(r2.guest_email) = lower($3)
  )
RETURNING id, status, ticket_code, guest_name, guest_email`,
    params: [
      slug,
      guestName,
      guestEmail,
      JSON.stringify(customAnswers),
      ticketCode,
    ],
  };

  try {
    const [lockedEventRows, insertedRows] = await executor.runTransaction([
      stmt1,
      stmt2,
    ]);

    const lockedEvent = lockedEventRows?.[0];
    if (!lockedEvent) {
      return { ok: false, error: "Event not found" };
    }

    const insertedRow = insertedRows?.[0];
    if (insertedRow) {
      return {
        ok: true,
        alreadyRegistered: false,
        registration: normalizeRegistrationRow(insertedRow),
      };
    }

    const eventId = Number(lockedEvent.id);
    const existing = await executor.findExistingRegistration(
      eventId,
      guestEmail,
    );

    if (!existing) {
      return {
        ok: false,
        error: "Could not complete registration. Please try again.",
      };
    }

    return {
      ok: true,
      alreadyRegistered: true,
      registration: existing,
    };
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      const eventId = executor.findEventIdBySlug
        ? await executor.findEventIdBySlug(slug)
        : null;
      if (eventId !== null) {
        const existing = await executor.findExistingRegistration(
          eventId,
          guestEmail,
        );
        if (existing) {
          return {
            ok: true,
            alreadyRegistered: true,
            registration: existing,
          };
        }
      }
      return {
        ok: false,
        error: "This email is already registered for the event.",
      };
    }
    throw error;
  }
}

export async function submitRsvpAction(
  input: SubmitRsvpInput,
): Promise<SubmitRsvpResult> {
  const result = await executeAtomicRsvp(createNeonRsvpExecutor(), input);
  if (result.ok) {
    safeRevalidatePublicEvent(input.slug);
  }
  return result;
}
