import { describe, expect, it, vi } from "vitest";
import {
  executeApproveRegistration,
  executeCheckInGuest,
  type ApproveRegistrationExecutor,
  type CheckInExecutor,
  type RegistrationStatus,
  type SqlStatement,
} from "@/actions/events";
import {
  executeDeleteVenue,
  executeUpdateVenue,
  type VenueExecutor,
  type VenueRecord,
} from "@/actions/venues";
import { handlePlanPost, type PlanRouteDeps, type ThreeAgentVenueInfo } from "@/lib/agents";
import type { SessionUser } from "@/lib/auth-session";
import type { SSEEvent } from "@/lib/schemas";

const MOCK_USER: SessionUser = {
  userId: 11,
  email: "organizer@organise.app",
  name: "Organizer One",
  exp: Date.now() + 3_600_000,
};

const MOCK_VENUE: ThreeAgentVenueInfo = {
  id: 5,
  name: "Main Innovation Auditorium",
  address: "Tech Campus Block A",
  capacity: 150,
  amenities: ["Stage", "Wi-Fi", "Projector"],
};

function makePlanRequest(body: unknown): Request {
  return new Request("http://localhost:3000/api/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function parseSsePayloads(rawText: string): SSEEvent[] {
  return rawText
    .split("\n\n")
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.startsWith("data:"))
    .map((chunk) => JSON.parse(chunk.replace(/^data:\s*/, "")) as SSEEvent);
}

describe("POST /api/plan (handlePlanPost)", () => {
  const validPayload = {
    prompt: "Organize a College AI Hackathon with 3 tracks, meals, and live demos.",
    venueId: 5,
    title: "College AI Hackathon",
    eventType: "hackathon",
    startTime: "2026-12-25T09:00:00Z",
    endTime: "2026-12-25T21:00:00Z",
    totalBudget: 75_000,
    seatLimit: 120,
    requireApproval: true,
  };

  it("returns 401 when unauthenticated", async () => {
    const res = await handlePlanPost(makePlanRequest(validPayload), {
      getSessionUser: async () => null,
    });
    expect(res.status).toBe(401);
  });

  it("returns 400 on invalid JSON or invalid PlanRequestSchema", async () => {
    const badJsonReq = new Request("http://localhost:3000/api/plan", {
      method: "POST",
      body: "{bad-json",
    });
    const resBadJson = await handlePlanPost(badJsonReq, {
      getSessionUser: async () => MOCK_USER,
    });
    expect(resBadJson.status).toBe(400);

    const resBadSchema = await handlePlanPost(
      makePlanRequest({
        ...validPayload,
        endTime: "2026-12-25T08:00:00Z", // before startTime
      }),
      {
        getSessionUser: async () => MOCK_USER,
      },
    );
    expect(resBadSchema.status).toBe(400);
  });

  it("returns 404 when venue is missing or not owned by user", async () => {
    const findVenue = vi.fn().mockResolvedValue(null);
    const res = await handlePlanPost(makePlanRequest(validPayload), {
      getSessionUser: async () => MOCK_USER,
      findVenueByIdForUser: findVenue,
    });
    expect(res.status).toBe(404);
    expect(findVenue).toHaveBeenCalledWith(5, MOCK_USER.userId);
  });

  it("returns 409 on venue collision and 400 on capacity exceeded pre-flight", async () => {
    const resCollision = await handlePlanPost(makePlanRequest(validPayload), {
      getSessionUser: async () => MOCK_USER,
      findVenueByIdForUser: async () => MOCK_VENUE,
      findVenueEventsForUser: async () => [
        {
          id: 99,
          title: "Conflicting Event",
          startTime: new Date("2026-12-25T15:00:00Z"),
          endTime: new Date("2026-12-25T23:00:00Z"),
        },
      ],
    });
    expect(resCollision.status).toBe(409);

    const resCapacity = await handlePlanPost(
      makePlanRequest({ ...validPayload, seatLimit: 151 }),
      {
        getSessionUser: async () => MOCK_USER,
        findVenueByIdForUser: async () => MOCK_VENUE,
        findVenueEventsForUser: async () => [],
      },
    );
    expect(resCapacity.status).toBe(400);
  });

  it("streams SSE stage & complete events offline with deterministic fallback adapters", async () => {
    const persistSpy = vi.fn(async (input) => ({
      eventId: 501,
      slug: input.slug,
    }));

    const deps: PlanRouteDeps = {
      getSessionUser: async () => MOCK_USER,
      findVenueByIdForUser: async () => MOCK_VENUE,
      findVenueEventsForUser: async () => [],
      persistPlannedEvent: persistSpy,
      agentDeps: {
        // Force both providers to fail cleanly -> deterministic synthesizer runs offline
        callLLM: (async (opts) => ({
          data: opts.deterministicGenerator(),
          provider: "deterministic-fallback",
          model: "local-synthesizer",
          fallbackUsed: true,
          fallbackReason: "offline test",
          durationMs: 1,
        })) as NonNullable<PlanRouteDeps["agentDeps"]>["callLLM"],
      },
    };

    const res = await handlePlanPost(makePlanRequest(validPayload), deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");

    const text = await res.text();
    const events = parseSsePayloads(text);

    const stages = events.filter((e) => e.type === "stage");
    expect(stages.some((s) => s.agent === "mastermind")).toBe(true);
    expect(stages.some((s) => s.agent === "workhorse")).toBe(true);
    expect(stages.some((s) => s.agent === "guardrails")).toBe(true);
    expect(stages.some((s) => s.agent === "critic")).toBe(true);
    expect(stages.some((s) => s.agent === "persisting" && s.status === "done")).toBe(
      true,
    );

    const complete = events.find((e) => e.type === "complete");
    expect(complete).toBeDefined();
    if (complete && complete.type === "complete") {
      expect(complete.eventId).toBe(501);
      expect(complete.slug).toMatch(/^college-ai-hackathon-/);
      expect(complete.auditSummary.guardrailViolationsFinal).toHaveLength(0);
    }
    expect(persistSpy).toHaveBeenCalledTimes(1);
  });

  it("emits SSE VENUE_COLLISION error if a concurrent event books the venue before persistence (TOCTOU guard)", async () => {
    let venueEventsCall = 0;
    const persistSpy = vi.fn();

    const res = await handlePlanPost(makePlanRequest(validPayload), {
      getSessionUser: async () => MOCK_USER,
      findVenueByIdForUser: async () => MOCK_VENUE,
      findVenueEventsForUser: async () => {
        venueEventsCall += 1;
        // First check (pre-flight) empty; second check (pre-persist TOCTOU) collides!
        if (venueEventsCall === 1) return [];
        return [
          {
            id: 888,
            title: "Race Winner Event",
            startTime: new Date("2026-12-25T10:00:00Z"),
            endTime: new Date("2026-12-25T14:00:00Z"),
          },
        ];
      },
      persistPlannedEvent: persistSpy,
      agentDeps: {
        callLLM: (async (opts) => ({
          data: opts.deterministicGenerator(),
          provider: "deterministic-fallback",
          model: "local-synthesizer",
          fallbackUsed: true,
          durationMs: 1,
        })) as NonNullable<PlanRouteDeps["agentDeps"]>["callLLM"],
      },
    });

    const events = parseSsePayloads(await res.text());
    expect(
      events.some((e) => e.type === "error" && e.code === "VENUE_COLLISION"),
    ).toBe(true);
    expect(persistSpy).not.toHaveBeenCalled();
  });
});

describe("executeApproveRegistration & executeCheckInGuest", () => {
  it("enforces 2-statement seat-cap on approval and allows idempotent re-approval at full capacity", async () => {
    const registrations = [
      { id: 1, eventId: 10, status: "APPROVED" as RegistrationStatus },
      { id: 2, eventId: 10, status: "PENDING" as RegistrationStatus },
      { id: 3, eventId: 10, status: "WAITLIST" as RegistrationStatus },
    ];
    const seatLimit = 2;
    const ownerUserId = 11;
    const capturedStatements: Array<[SqlStatement, SqlStatement]> = [];

    const executor: ApproveRegistrationExecutor = {
      async runTransaction(statements) {
        capturedStatements.push(statements);
        const [stmt1, stmt2] = statements;
        const eventId = Number(stmt1.params[0]);
        const userId = Number(stmt1.params[1]);
        if (eventId !== 10 || userId !== ownerUserId) {
          return [[], []];
        }

        const regId = Number(stmt2.params[0]);
        const target = registrations.find(
          (r) => r.id === regId && r.eventId === eventId,
        );
        if (!target) {
          return [[{ id: eventId }], []];
        }

        const otherApprovedCount = registrations.filter(
          (r) =>
            r.eventId === eventId &&
            r.status === "APPROVED" &&
            r.id !== regId,
        ).length;

        if (otherApprovedCount >= seatLimit) {
          return [[{ id: eventId }], []];
        }

        target.status = "APPROVED";
        return [[{ id: eventId }], [{ id: target.id, status: target.status }]];
      },
    };

    // Approve registration #2 -> reaches seatLimit (2/2)
    const approve2 = await executeApproveRegistration(executor, {
      eventId: 10,
      userId: ownerUserId,
      registrationId: 2,
    });
    expect(approve2).toEqual({
      ok: true,
      registration: { id: 2, status: "APPROVED" },
    });

    // Verify 2-statement SQL structure (FOR UPDATE + r.id <> $1 exclusion)
    expect(capturedStatements[0]?.[0].query).toMatch(/FOR\s+UPDATE/i);
    expect(capturedStatements[0]?.[1].query).toMatch(/r\.id\s*<>\s*\$1/i);

    // 3rd approval (#3) exceeds seatLimit -> rejected
    const approve3 = await executeApproveRegistration(executor, {
      eventId: 10,
      userId: ownerUserId,
      registrationId: 3,
    });
    expect(approve3.ok).toBe(false);

    // Re-approving #2 when at full capacity (2/2) remains idempotent
    const reapprove2 = await executeApproveRegistration(executor, {
      eventId: 10,
      userId: ownerUserId,
      registrationId: 2,
    });
    expect(reapprove2).toEqual({
      ok: true,
      registration: { id: 2, status: "APPROVED" },
    });

    // Non-owner fails
    const nonOwner = await executeApproveRegistration(executor, {
      eventId: 10,
      userId: 999,
      registrationId: 3,
    });
    expect(nonOwner).toEqual({ ok: false, error: "Event not found." });
  });

  it("enforces atomic conditional check-in idempotency and status checks", async () => {
    const store = [
      {
        id: 1,
        eventId: 10,
        guestName: "Aarav Mehta",
        ticketCode: "ORG-A1B2C3D4",
        status: "APPROVED" as RegistrationStatus,
        checkedInAt: null as Date | null,
      },
      {
        id: 2,
        eventId: 10,
        guestName: "Pending Guest",
        ticketCode: "ORG-PEND0001",
        status: "PENDING" as RegistrationStatus,
        checkedInAt: null as Date | null,
      },
    ];

    const checkInExec: CheckInExecutor = {
      async verifyEventOwner(eventId, userId) {
        return eventId === 10 && userId === 11;
      },
      async atomicCheckIn(eventId, ticketCode) {
        const row = store.find(
          (r) =>
            r.eventId === eventId &&
            r.ticketCode === ticketCode &&
            r.status === "APPROVED" &&
            r.checkedInAt === null,
        );
        if (!row) return null;
        row.checkedInAt = new Date("2026-12-25T09:15:00Z");
        return {
          id: row.id,
          guestName: row.guestName,
          checkedInAt: row.checkedInAt,
        };
      },
      async findRegistrationByTicket(eventId, ticketCode) {
        const row = store.find(
          (r) => r.eventId === eventId && r.ticketCode === ticketCode,
        );
        return row
          ? {
              id: row.id,
              guestName: row.guestName,
              status: row.status,
              checkedInAt: row.checkedInAt,
            }
          : null;
      },
    };

    const firstScan = await executeCheckInGuest(checkInExec, {
      eventId: 10,
      userId: 11,
      ticketCode: "org-a1b2c3d4", // normalized uppercase
    });
    expect(firstScan.ok).toBe(true);

    const secondScan = await executeCheckInGuest(checkInExec, {
      eventId: 10,
      userId: 11,
      ticketCode: "ORG-A1B2C3D4",
    });
    expect(secondScan.ok).toBe(false);
    if (!secondScan.ok) {
      expect(secondScan.code).toBe("ALREADY_CHECKED_IN");
    }

    const pendingScan = await executeCheckInGuest(checkInExec, {
      eventId: 10,
      userId: 11,
      ticketCode: "ORG-PEND0001",
    });
    expect(pendingScan.ok).toBe(false);
    if (!pendingScan.ok) {
      expect(pendingScan.code).toBe("NOT_APPROVED");
    }

    const wrongOwner = await executeCheckInGuest(checkInExec, {
      eventId: 10,
      userId: 999,
      ticketCode: "ORG-A1B2C3D4",
    });
    expect(wrongOwner.ok).toBe(false);
    if (!wrongOwner.ok) {
      expect(wrongOwner.code).toBe("NOT_FOUND");
    }
  });
});

describe("executeUpdateVenue & executeDeleteVenue", () => {
  function makeVenueExecutor(maxSeatLimit: number, inUse = false): VenueExecutor {
    const ownedVenue: VenueRecord = {
      id: 5,
      userId: 11,
      name: "Auditorium",
      address: "123 Campus Rd",
      capacity: 150,
      amenities: ["Wi-Fi"],
      createdAt: new Date("2026-12-01T00:00:00Z"),
    };

    return {
      async createVenue(data) {
        return { ...ownedVenue, ...data, id: 6 };
      },
      async findVenueByIdForUser(venueId, userId) {
        return venueId === 5 && userId === 11 ? ownedVenue : null;
      },
      async getMaxEventSeatLimitForVenue() {
        return maxSeatLimit;
      },
      async updateVenueForUser(venueId, userId, data) {
        if (venueId !== 5 || userId !== 11) return null;
        return { ...ownedVenue, ...data };
      },
      async deleteVenueForUser(venueId, userId) {
        if (venueId !== 5 || userId !== 11) return false;
        if (inUse) {
          const fkErr = new Error("foreign key violation") as Error & {
            code: string;
          };
          fkErr.code = "23503";
          throw fkErr;
        }
        return true;
      },
    };
  }

  it("enforces ownership and capacity shrink guard on updateVenue", async () => {
    const exec = makeVenueExecutor(120);

    const notOwned = await executeUpdateVenue(exec, 999, {
      venueId: 5,
      name: "Auditorium",
      address: "123 Campus Rd",
      capacity: 200,
    });
    expect(notOwned).toEqual({
      ok: false,
      code: "NOT_FOUND",
      error: "Venue not found.",
    });

    const shrinkRejected = await executeUpdateVenue(exec, 11, {
      venueId: 5,
      name: "Auditorium",
      address: "123 Campus Rd",
      capacity: 119,
    });
    expect(shrinkRejected.ok).toBe(false);
    if (!shrinkRejected.ok) {
      expect(shrinkRejected.code).toBe("CAPACITY_CONFLICT");
    }

    const exactAllowed = await executeUpdateVenue(exec, 11, {
      venueId: 5,
      name: "Auditorium",
      address: "123 Campus Rd",
      capacity: 120,
    });
    expect(exactAllowed.ok).toBe(true);
  });

  it("enforces ownership and FK restrict handling on deleteVenue", async () => {
    const inUseExec = makeVenueExecutor(100, true);
    const inUseRes = await executeDeleteVenue(inUseExec, 11, { venueId: 5 });
    expect(inUseRes.ok).toBe(false);
    if (!inUseRes.ok) {
      expect(inUseRes.code).toBe("VENUE_IN_USE");
    }

    const freeExec = makeVenueExecutor(0, false);
    const notOwner = await executeDeleteVenue(freeExec, 999, { venueId: 5 });
    expect(notOwner).toEqual({
      ok: false,
      code: "NOT_FOUND",
      error: "Venue not found.",
    });

    const deleted = await executeDeleteVenue(freeExec, 11, { venueId: 5 });
    expect(deleted).toEqual({ ok: true, deletedId: 5 });
  });
});
