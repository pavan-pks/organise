import { describe, expect, it } from "vitest";
import {
  executeAtomicRsvp,
  type RsvpBatchExecutor,
  type RsvpRegistrationRecord,
  type RsvpSqlStatement,
} from "@/actions/rsvp";

interface SimulatedEvent {
  id: number;
  slug: string;
  seatLimit: number;
  requireApproval: boolean;
}

interface SimulatedReg {
  id: number;
  eventId: number;
  guestName: string;
  guestEmail: string;
  customAnswers: Record<string, string>;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WAITLIST";
  ticketCode: string;
}

/**
 * Simulates PostgreSQL READ COMMITTED row-lock serialization over a 2-statement
 * neon-http non-interactive transaction:
 * - Concurrent transactions queue on Statement 1 (`SELECT ... FOR UPDATE`).
 * - Once a transaction acquires the event row lock, Statement 2 runs against a
 *   fresh post-lock committed snapshot, guaranteeing zero overbooking.
 */
function createSerializedReadCommittedRsvpHarness(
  initialEvents: SimulatedEvent[],
) {
  const eventsTable = [...initialEvents];
  const regsTable: SimulatedReg[] = [];
  let nextRegId = 1;
  let lockChain: Promise<void> = Promise.resolve();
  const capturedBatches: Array<[RsvpSqlStatement, RsvpSqlStatement]> = [];

  const acquireRowLock = async <T>(fn: () => Promise<T>): Promise<T> => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = lockChain;
    lockChain = prev.then(() => gate);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };

  const executor: RsvpBatchExecutor = {
    async runTransaction(statements) {
      capturedBatches.push(statements);

      return acquireRowLock(async () => {
        // Yield a microtask to ensure concurrent callers contend on the lock
        await Promise.resolve();

        const [stmt1, stmt2] = statements;
        const slug = String(stmt1.params[0]);
        const event = eventsTable.find((e) => e.slug === slug);

        if (!event) {
          return [[], []];
        }

        // Statement 1 result (locks event row)
        const stmt1Rows = [
          {
            id: event.id,
            seat_limit: event.seatLimit,
            require_approval: event.requireApproval,
          },
        ];

        // Statement 2 evaluates fresh post-lock snapshot
        const [, guestNameRaw, guestEmailRaw, , ticketCodeRaw] = stmt2.params;
        const guestName = String(guestNameRaw);
        const guestEmail = String(guestEmailRaw).toLowerCase();
        const ticketCode = String(ticketCodeRaw);

        const existing = regsTable.find(
          (r) =>
            r.eventId === event.id &&
            r.guestEmail.toLowerCase() === guestEmail,
        );
        if (existing) {
          return [stmt1Rows, []];
        }

        const approvedCount = regsTable.filter(
          (r) => r.eventId === event.id && r.status === "APPROVED",
        ).length;

        const status: SimulatedReg["status"] =
          approvedCount >= event.seatLimit
            ? "WAITLIST"
            : event.requireApproval
              ? "PENDING"
              : "APPROVED";

        const created: SimulatedReg = {
          id: nextRegId++,
          eventId: event.id,
          guestName,
          guestEmail,
          customAnswers: {},
          status,
          ticketCode,
        };
        regsTable.push(created);

        const stmt2Rows = [
          {
            id: created.id,
            status: created.status,
            ticket_code: created.ticketCode,
            guest_name: created.guestName,
            guest_email: created.guestEmail,
          },
        ];

        return [stmt1Rows, stmt2Rows];
      });
    },

    async findExistingRegistration(
      eventId: number,
      guestEmail: string,
    ): Promise<RsvpRegistrationRecord | null> {
      const normalized = guestEmail.trim().toLowerCase();
      const found = regsTable.find(
        (r) => r.eventId === eventId && r.guestEmail.toLowerCase() === normalized,
      );
      if (!found) return null;
      return {
        id: found.id,
        status: found.status,
        ticketCode: found.ticketCode,
        guestName: found.guestName,
        guestEmail: found.guestEmail,
      };
    },

    async findEventIdBySlug(slug: string): Promise<number | null> {
      return eventsTable.find((e) => e.slug === slug)?.id ?? null;
    },
  };

  return { executor, regsTable, capturedBatches };
}

describe("atomic RSVP concurrency & 2-statement FOR UPDATE SQL", () => {
  it("issues the exact 2-statement FOR UPDATE + post-lock INSERT batch SQL", async () => {
    const harness = createSerializedReadCommittedRsvpHarness([
      { id: 1, slug: "ai-summit", seatLimit: 5, requireApproval: false },
    ]);

    const res = await executeAtomicRsvp(harness.executor, {
      slug: "ai-summit",
      guestName: "Ada Lovelace",
      guestEmail: "Ada@Example.com",
      customAnswers: { github: "https://github.com/ada" },
    });

    expect(res.ok).toBe(true);
    expect(harness.capturedBatches).toHaveLength(1);

    const [stmt1, stmt2] = harness.capturedBatches[0];
    expect(stmt1.query).toMatch(/SELECT\s+id,\s*seat_limit,\s*require_approval/i);
    expect(stmt1.query).toMatch(/FROM\s+events/i);
    expect(stmt1.query).toMatch(/FOR\s+UPDATE/i);

    expect(stmt2.query).toMatch(/INSERT\s+INTO\s+registrations/i);
    expect(stmt2.query).toMatch(/status\s*=\s*'APPROVED'/i);
    expect(stmt2.query).toMatch(/WAITLIST/i);
    expect(stmt2.query).toMatch(/PENDING/i);
    expect(stmt2.query).toMatch(/NOT\s+EXISTS/i);
    expect(stmt2.query).toMatch(/RETURNING/i);
  });

  it("serializes 20 concurrent RSVPs for seatLimit = 5 -> exactly 5 APPROVED, 15 WAITLIST, zero overbooking", async () => {
    const harness = createSerializedReadCommittedRsvpHarness([
      { id: 10, slug: "birthday-bash", seatLimit: 5, requireApproval: false },
    ]);

    const submissions = Array.from({ length: 20 }, (_, idx) =>
      executeAtomicRsvp(harness.executor, {
        slug: "birthday-bash",
        guestName: `Guest ${idx + 1}`,
        guestEmail: `guest${idx + 1}@example.com`,
      }),
    );

    const results = await Promise.all(submissions);
    expect(results.every((r) => r.ok)).toBe(true);

    const okResults = results.filter((r) => r.ok);
    const approved = okResults.filter(
      (r) => r.registration.status === "APPROVED",
    );
    const waitlisted = okResults.filter(
      (r) => r.registration.status === "WAITLIST",
    );

    expect(approved).toHaveLength(5);
    expect(waitlisted).toHaveLength(15);
    expect(
      harness.regsTable.filter((r) => r.status === "APPROVED"),
    ).toHaveLength(5);
    expect(
      harness.regsTable.filter((r) => r.status === "WAITLIST"),
    ).toHaveLength(15);

    // Every ticket code is unique
    const ticketCodes = new Set(okResults.map((r) => r.registration.ticketCode));
    expect(ticketCodes.size).toBe(20);
  });

  it("handles duplicate-email submissions idempotently without consuming an extra seat", async () => {
    const harness = createSerializedReadCommittedRsvpHarness([
      { id: 2, slug: "web-workshop", seatLimit: 2, requireApproval: false },
    ]);

    const first = await executeAtomicRsvp(harness.executor, {
      slug: "web-workshop",
      guestName: "Riya Sharma",
      guestEmail: "riya@example.com",
    });
    const duplicate = await executeAtomicRsvp(harness.executor, {
      slug: "web-workshop",
      guestName: "Riya S.",
      guestEmail: "  RIYA@EXAMPLE.COM ",
    });
    const secondGuest = await executeAtomicRsvp(harness.executor, {
      slug: "web-workshop",
      guestName: "Kabir Patel",
      guestEmail: "kabir@example.com",
    });

    expect(first.ok).toBe(true);
    expect(duplicate.ok).toBe(true);
    expect(secondGuest.ok).toBe(true);

    if (first.ok && duplicate.ok && secondGuest.ok) {
      expect(first.alreadyRegistered).toBe(false);
      expect(duplicate.alreadyRegistered).toBe(true);
      expect(duplicate.registration.ticketCode).toBe(
        first.registration.ticketCode,
      );
      expect(duplicate.registration.status).toBe("APPROVED");
      // Second unique guest still gets the 2nd approved seat
      expect(secondGuest.alreadyRegistered).toBe(false);
      expect(secondGuest.registration.status).toBe("APPROVED");
    }
    expect(harness.regsTable).toHaveLength(2);
  });

  it("assigns PENDING when requireApproval = true and seats remain, and WAITLIST once approved count hits seatLimit", async () => {
    const harness = createSerializedReadCommittedRsvpHarness([
      { id: 3, slug: "college-hack", seatLimit: 2, requireApproval: true },
    ]);

    // Pre-approve 1 guest -> 1 seat remaining
    harness.regsTable.push({
      id: 99,
      eventId: 3,
      guestName: "Seeded Approved",
      guestEmail: "seeded@example.com",
      customAnswers: {},
      status: "APPROVED",
      ticketCode: "ORG-SEED0001",
    });

    const pendingRes = await executeAtomicRsvp(harness.executor, {
      slug: "college-hack",
      guestName: "Applicant One",
      guestEmail: "applicant1@example.com",
    });
    expect(pendingRes.ok).toBe(true);
    if (pendingRes.ok) {
      expect(pendingRes.registration.status).toBe("PENDING");
    }

    // Fill the 2nd approved seat
    harness.regsTable.push({
      id: 100,
      eventId: 3,
      guestName: "Seeded Approved 2",
      guestEmail: "seeded2@example.com",
      customAnswers: {},
      status: "APPROVED",
      ticketCode: "ORG-SEED0002",
    });

    const waitlistRes = await executeAtomicRsvp(harness.executor, {
      slug: "college-hack",
      guestName: "Applicant Two",
      guestEmail: "applicant2@example.com",
    });
    expect(waitlistRes.ok).toBe(true);
    if (waitlistRes.ok) {
      expect(waitlistRes.registration.status).toBe("WAITLIST");
    }
  });

  it("returns Event not found for unknown slug and rejects invalid inputs", async () => {
    const harness = createSerializedReadCommittedRsvpHarness([]);

    const missing = await executeAtomicRsvp(harness.executor, {
      slug: "missing-event",
      guestName: "Guest User",
      guestEmail: "guest@example.com",
    });
    expect(missing).toEqual({ ok: false, error: "Event not found" });

    const badEmail = await executeAtomicRsvp(harness.executor, {
      slug: "missing-event",
      guestName: "Guest User",
      guestEmail: "not-an-email",
    });
    expect(badEmail.ok).toBe(false);
  });
});
