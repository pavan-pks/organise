"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { events, venues } from "@/db/schema";
import { requireSessionUser } from "@/lib/auth-session";

export interface VenueRecord {
  id: number;
  userId: number;
  name: string;
  address: string;
  capacity: number;
  amenities: string[];
  createdAt: Date;
}

export interface CreateVenueInput {
  name: string;
  address: string;
  capacity: number;
  amenities?: string[];
}

export interface UpdateVenueInput {
  venueId: number;
  name: string;
  address: string;
  capacity: number;
  amenities?: string[];
}

export interface DeleteVenueInput {
  venueId: number;
}

export interface VenueExecutor {
  createVenue(data: {
    userId: number;
    name: string;
    address: string;
    capacity: number;
    amenities: string[];
  }): Promise<VenueRecord>;
  findVenueByIdForUser(
    venueId: number,
    userId: number,
  ): Promise<VenueRecord | null>;
  getMaxEventSeatLimitForVenue(
    venueId: number,
    userId: number,
  ): Promise<number>;
  updateVenueForUser(
    venueId: number,
    userId: number,
    data: {
      name: string;
      address: string;
      capacity: number;
      amenities: string[];
    },
  ): Promise<VenueRecord | null>;
  deleteVenueForUser(venueId: number, userId: number): Promise<boolean>;
}

export type VenueActionResult =
  | { ok: true; venue: VenueRecord }
  | {
      ok: false;
      code: "VALIDATION_ERROR" | "NOT_FOUND" | "CAPACITY_CONFLICT";
      error: string;
    };

export type DeleteVenueResult =
  | { ok: true; deletedId: number }
  | {
      ok: false;
      code: "VALIDATION_ERROR" | "NOT_FOUND" | "VENUE_IN_USE";
      error: string;
    };

const CreateVenueSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Venue name must be at least 2 characters.")
    .max(120, "Venue name must be at most 120 characters."),
  address: z
    .string()
    .trim()
    .min(3, "Address must be at least 3 characters.")
    .max(240, "Address must be at most 240 characters."),
  capacity: z.coerce
    .number()
    .int("Capacity must be a whole number.")
    .min(1, "Capacity must be at least 1.")
    .max(100_000, "Capacity cannot exceed 100,000."),
  amenities: z
    .array(z.string().trim().min(1))
    .max(20, "Maximum 20 amenities allowed.")
    .default([]),
});

const UpdateVenueSchema = CreateVenueSchema.extend({
  venueId: z.coerce.number().int().positive("Invalid venue ID."),
});

const DeleteVenueSchema = z.object({
  venueId: z.coerce.number().int().positive("Invalid venue ID."),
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

function safeRevalidateVenues(): void {
  try {
    revalidatePath("/venues");
    revalidatePath("/dashboard");
  } catch {
    // No-op when executed outside a Next.js request context.
  }
}

function createDrizzleVenueExecutor(): VenueExecutor {
  const db = getDb();

  return {
    async createVenue(data) {
      const [created] = await db
        .insert(venues)
        .values({
          userId: data.userId,
          name: data.name,
          address: data.address,
          capacity: data.capacity,
          amenities: data.amenities,
        })
        .returning();

      if (!created) {
        throw new Error("Failed to create venue.");
      }
      return created;
    },

    async findVenueByIdForUser(venueId, userId) {
      const [found] = await db
        .select()
        .from(venues)
        .where(and(eq(venues.id, venueId), eq(venues.userId, userId)))
        .limit(1);

      return found ?? null;
    },

    async getMaxEventSeatLimitForVenue(venueId, userId) {
      const [row] = await db
        .select({
          maxSeatLimit: sql<number>`coalesce(max(${events.seatLimit}), 0)::int`,
        })
        .from(events)
        .where(and(eq(events.venueId, venueId), eq(events.userId, userId)));

      return row?.maxSeatLimit ?? 0;
    },

    async updateVenueForUser(venueId, userId, data) {
      const [updated] = await db
        .update(venues)
        .set({
          name: data.name,
          address: data.address,
          capacity: data.capacity,
          amenities: data.amenities,
        })
        .where(and(eq(venues.id, venueId), eq(venues.userId, userId)))
        .returning();

      return updated ?? null;
    },

    async deleteVenueForUser(venueId, userId) {
      const deleted = await db
        .delete(venues)
        .where(and(eq(venues.id, venueId), eq(venues.userId, userId)))
        .returning({ id: venues.id });

      return deleted.length > 0;
    },
  };
}

export async function executeCreateVenue(
  executor: VenueExecutor,
  userId: number,
  input: CreateVenueInput,
): Promise<VenueActionResult> {
  const parsed = CreateVenueSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Invalid venue data.",
    };
  }

  const venue = await executor.createVenue({
    userId,
    name: parsed.data.name,
    address: parsed.data.address,
    capacity: parsed.data.capacity,
    amenities: parsed.data.amenities,
  });

  return { ok: true, venue };
}

export async function executeUpdateVenue(
  executor: VenueExecutor,
  userId: number,
  input: UpdateVenueInput,
): Promise<VenueActionResult> {
  const parsed = UpdateVenueSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Invalid venue update data.",
    };
  }

  const existing = await executor.findVenueByIdForUser(
    parsed.data.venueId,
    userId,
  );
  if (!existing) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Venue not found.",
    };
  }

  const maxSeatLimit = await executor.getMaxEventSeatLimitForVenue(
    parsed.data.venueId,
    userId,
  );
  if (parsed.data.capacity < maxSeatLimit) {
    return {
      ok: false,
      code: "CAPACITY_CONFLICT",
      error: `Cannot reduce capacity below ${maxSeatLimit}; existing scheduled events at this venue require ${maxSeatLimit} seats.`,
    };
  }

  const updated = await executor.updateVenueForUser(
    parsed.data.venueId,
    userId,
    {
      name: parsed.data.name,
      address: parsed.data.address,
      capacity: parsed.data.capacity,
      amenities: parsed.data.amenities,
    },
  );

  if (!updated) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "Venue not found.",
    };
  }

  return { ok: true, venue: updated };
}

export async function executeDeleteVenue(
  executor: VenueExecutor,
  userId: number,
  input: DeleteVenueInput,
): Promise<DeleteVenueResult> {
  const parsed = DeleteVenueSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Invalid venue ID.",
    };
  }

  try {
    const deleted = await executor.deleteVenueForUser(
      parsed.data.venueId,
      userId,
    );
    if (!deleted) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: "Venue not found.",
      };
    }

    return { ok: true, deletedId: parsed.data.venueId };
  } catch (error) {
    if (getPgErrorCode(error) === "23503") {
      return {
        ok: false,
        code: "VENUE_IN_USE",
        error: "Cannot delete a venue that still has scheduled events.",
      };
    }
    throw error;
  }
}

export async function createVenueAction(
  input: CreateVenueInput,
): Promise<VenueActionResult> {
  const session = await requireSessionUser();
  const result = await executeCreateVenue(
    createDrizzleVenueExecutor(),
    session.userId,
    input,
  );
  if (result.ok) {
    safeRevalidateVenues();
  }
  return result;
}

export async function updateVenueAction(
  input: UpdateVenueInput,
): Promise<VenueActionResult> {
  const session = await requireSessionUser();
  const result = await executeUpdateVenue(
    createDrizzleVenueExecutor(),
    session.userId,
    input,
  );
  if (result.ok) {
    safeRevalidateVenues();
  }
  return result;
}

export async function deleteVenueAction(
  input: DeleteVenueInput,
): Promise<DeleteVenueResult> {
  const session = await requireSessionUser();
  const result = await executeDeleteVenue(
    createDrizzleVenueExecutor(),
    session.userId,
    input,
  );
  if (result.ok) {
    safeRevalidateVenues();
  }
  return result;
}
