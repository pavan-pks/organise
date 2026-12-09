import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  executeApproveRegistration,
  executeCheckInGuest,
  type ApproveRegistrationExecutor,
} from "@/actions/events";
import { executeAtomicRsvp, type RsvpBatchExecutor } from "@/actions/rsvp";
import {
  handlePlanPost,
  runThreeAgentPlan,
  type PlanRouteDeps,
} from "@/lib/agents";
import {
  getAuthSecret,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "@/lib/auth-session";
import {
  enforceDeterministicRepairs,
  runDeterministicGuardrails,
} from "@/lib/guardrails";
import {
  callStructuredLLM,
  extractJsonString,
  type CallStructuredLLMOptions,
  type StructuredLLMResult,
} from "@/lib/llm";
import { DEMO_EVENT_PRESETS, getPresetTimeWindow } from "@/lib/presets";
import {
  AgentAuditLogSchema,
  PlanRequestSchema,
  normalizeWorkhorseScheduleTimes,
} from "@/lib/schemas";

const offlineCallLLM = (async <T>(
  opts: CallStructuredLLMOptions<T>,
): Promise<StructuredLLMResult<T>> => ({
  data: opts.deterministicGenerator(),
  provider: "deterministic-fallback",
  model: "local-synthesizer",
  fallbackUsed: true,
  durationMs: 1,
})) as NonNullable<PlanRouteDeps["agentDeps"]>["callLLM"];

describe("Gate 2 Challenger Regression & Edge-Case Suite", () => {
  // 1. Guardrail & Repair Math Edge Cases
  it("handles totalBudget = 0 and totalBudget = 1 with 10 budget items in enforceDeterministicRepairs", () => {
    const start = new Date("2026-12-20T09:00:00Z");
    const end = new Date("2026-12-20T18:00:00Z");
    const items10 = Array.from({ length: 10 }, (_, i) => ({
      key: `b_${i}`,
      category: "Cat",
      itemName: `Item ${i}`,
      plannedAmount: i === 0 ? 10 : 1,
      wasFixedByCritic: false,
    }));
    const draft = {
      eventTitle: "Tiny Budget",
      scheduleItems: [
        {
          key: "s1",
          startTime: "2026-12-20T09:00:00Z",
          endTime: "2026-12-20T10:00:00Z",
          activity: "Setup",
          owner: "Ops",
          wasFixedByCritic: false,
        },
      ],
      budgetItems: items10,
      checklistItems: [{ task: "Do it", timelineGroup: "Event Day" }],
      publicModules: {
        tagline: "t",
        description: "d",
        accentColor: "#2563eb",
        customQuestions: [],
        faq: [],
        sections: [],
      },
    };

    for (const cap of [0, 1]) {
      const rep = runDeterministicGuardrails({
        totalBudget: cap,
        seatLimit: 10,
        venueCapacity: 20,
        venueName: "Hall",
        eventStart: start,
        eventEnd: end,
        existingVenueEvents: [],
        scheduleItems: draft.scheduleItems,
        budgetItems: draft.budgetItems,
      });
      const fixed = enforceDeterministicRepairs(draft, rep, {
        totalBudget: cap,
        eventStart: start,
        eventEnd: end,
      });
      const check = runDeterministicGuardrails({
        totalBudget: cap,
        seatLimit: 10,
        venueCapacity: 20,
        venueName: "Hall",
        eventStart: start,
        eventEnd: end,
        existingVenueEvents: [],
        scheduleItems: fixed.scheduleItems,
        budgetItems: fixed.budgetItems,
      });
      expect(check.passed).toBe(true);
      expect(check.plannedTotal).toBeLessThanOrEqual(cap);
    }
  });

  it("handles huge totalBudget = 100_000_000 in guardrails and repairs", () => {
    const start = new Date("2026-12-20T09:00:00Z");
    const end = new Date("2026-12-20T18:00:00Z");
    const items = Array.from({ length: 10 }, (_, i) => ({
      key: `b_${i}`,
      category: "Cat",
      itemName: `Item ${i}`,
      plannedAmount: 50_000_000,
      wasFixedByCritic: false,
    }));
    const draft = {
      eventTitle: "Huge Budget",
      scheduleItems: [
        {
          key: "s1",
          startTime: "2026-12-20T09:00:00Z",
          endTime: "2026-12-20T10:00:00Z",
          activity: "Setup",
          owner: "Ops",
          wasFixedByCritic: false,
        },
      ],
      budgetItems: items,
      checklistItems: [{ task: "Do it", timelineGroup: "Event Day" }],
      publicModules: {
        tagline: "t",
        description: "d",
        accentColor: "#2563eb",
        customQuestions: [],
        faq: [],
        sections: [],
      },
    };
    const rep = runDeterministicGuardrails({
      totalBudget: 100_000_000,
      seatLimit: 10,
      venueCapacity: 20,
      venueName: "Hall",
      eventStart: start,
      eventEnd: end,
      existingVenueEvents: [],
      scheduleItems: draft.scheduleItems,
      budgetItems: draft.budgetItems,
    });
    const fixed = enforceDeterministicRepairs(draft, rep, {
      totalBudget: 100_000_000,
      eventStart: start,
      eventEnd: end,
    });
    const post = runDeterministicGuardrails({
      totalBudget: 100_000_000,
      seatLimit: 10,
      venueCapacity: 20,
      venueName: "Hall",
      eventStart: start,
      eventEnd: end,
      existingVenueEvents: [],
      scheduleItems: fixed.scheduleItems,
      budgetItems: fixed.budgetItems,
    });
    expect(post.passed).toBe(true);
    expect(post.plannedTotal).toBe(100_000_000);
  });

  it("handles 1-minute event window with 10 schedule items in enforceDeterministicRepairs", () => {
    const start = new Date("2026-12-20T09:00:00.000Z");
    const end = new Date("2026-12-20T09:01:00.000Z");
    const scheduleItems = Array.from({ length: 10 }, (_, i) => ({
      key: `s_${i}`,
      startTime: "2026-12-20T09:00:00.000Z",
      endTime: "2026-12-20T09:10:00.000Z",
      activity: `Block ${i}`,
      owner: "Ops",
      wasFixedByCritic: false,
    }));
    const draft = {
      eventTitle: "1min Window",
      scheduleItems,
      budgetItems: [
        { key: "b1", category: "C", itemName: "I", plannedAmount: 100, wasFixedByCritic: false },
      ],
      checklistItems: [{ task: "Do", timelineGroup: "Event Day" }],
      publicModules: {
        tagline: "t",
        description: "d",
        accentColor: "#2563eb",
        customQuestions: [],
        faq: [],
        sections: [],
      },
    };
    const rep = runDeterministicGuardrails({
      totalBudget: 100,
      seatLimit: 1,
      venueCapacity: 10,
      venueName: "Hall",
      eventStart: start,
      eventEnd: end,
      existingVenueEvents: [],
      scheduleItems: draft.scheduleItems,
      budgetItems: draft.budgetItems,
    });
    const fixed = enforceDeterministicRepairs(draft, rep, {
      totalBudget: 100,
      eventStart: start,
      eventEnd: end,
    });
    const post = runDeterministicGuardrails({
      totalBudget: 100,
      seatLimit: 1,
      venueCapacity: 10,
      venueName: "Hall",
      eventStart: start,
      eventEnd: end,
      existingVenueEvents: [],
      scheduleItems: fixed.scheduleItems,
      budgetItems: fixed.budgetItems,
    });
    expect(post.passed).toBe(true);
  });

  it("REGRESSION: 1-millisecond event window accepted by PlanRequestSchema produces guardrail violations / zero-length intervals", async () => {
    const start = new Date("2026-12-20T09:00:00.000Z");
    const end = new Date("2026-12-20T09:00:00.001Z");

    // PlanRequestSchema currently accepts 1ms windows
    const reqParsed = PlanRequestSchema.safeParse({
      prompt: "Test 1ms hackathon window in deterministic fallback mode.",
      venueId: 1,
      eventType: "hackathon",
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalBudget: 1000,
      seatLimit: 10,
      requireApproval: false,
    });
    expect(reqParsed.success).toBe(true);

    // Yet runThreeAgentPlan produces final plan with 6 INVALID_TIME_RANGE violations
    const result = await runThreeAgentPlan(
      {
        prompt: "Test 1ms hackathon window in deterministic fallback mode.",
        eventType: "hackathon",
        startTime: start,
        endTime: end,
        totalBudget: 1000,
        seatLimit: 10,
        requireApproval: false,
        venue: { id: 1, name: "Hall", address: "Addr", capacity: 20, amenities: [] },
        existingVenueEvents: [],
      },
      {
        callLLM: offlineCallLLM,
      },
    );
    expect(result.auditLog.guardrailViolationsFinal).toHaveLength(0);
  });

  it("produces Zod-valid violations for NaN and Infinity guardrail inputs", () => {
    const rep = runDeterministicGuardrails({
      totalBudget: Number.NaN,
      seatLimit: Number.POSITIVE_INFINITY,
      venueCapacity: 100,
      venueName: "Hall",
      eventStart: new Date("2026-12-20T09:00:00Z"),
      eventEnd: new Date("2026-12-20T18:00:00Z"),
      existingVenueEvents: [],
      scheduleItems: [],
      budgetItems: [{ key: "b1", itemName: "X", plannedAmount: Number.POSITIVE_INFINITY }],
    });
    expect(rep.passed).toBe(false);
    const auditCheck = AgentAuditLogSchema.safeParse({
      iterationsRun: 1,
      maxIterations: 2,
      steps: [],
      guardrailViolationsBeforeFix: rep.violations,
      guardrailViolationsFinal: rep.violations,
      criticFindings: [],
      fixedItemCount: 0,
    });
    expect(auditCheck.success).toBe(true);
  });

  it("REGRESSION: normalizeWorkhorseScheduleTimes resolves overnight endTime > eventEnd to next calendar day instead of previous day", () => {
    const raw = {
      eventTitle: "Overnight Hackathon",
      scheduleItems: [
        {
          key: "s1",
          startTime: "23:30",
          endTime: "00:30",
          activity: "Midnight Snack",
          owner: "Ops",
        },
      ],
      budgetItems: [{ key: "b1", category: "C", itemName: "I", plannedAmount: 100 }],
      checklistItems: [{ task: "Do", timelineGroup: "Event Day" }],
      publicModules: { tagline: "t", description: "d", accentColor: "#2563eb" },
    };

    const normalized = normalizeWorkhorseScheduleTimes(
      raw,
      "2026-12-20T22:00:00+05:30",
      "2026-12-21T00:15:00+05:30",
    );
    const startMs = Date.parse(normalized.scheduleItems[0].startTime);
    const endMs = Date.parse(normalized.scheduleItems[0].endTime);
    expect(endMs).toBeGreaterThan(startMs);
    expect(normalized.scheduleItems[0].endTime).toBe("2026-12-21T00:30:00+05:30");
  });

  // 2. LLM Wrapper & JSON Extraction Edge Cases
  it("extracts JSON cleanly when <think>...</think> contains braces before the real JSON payload", () => {
    const extracted = extractJsonString(
      `<think>Example schema: {"a": 1}\nLet me trace {foo}</think>\n{"summary": "ok", "count": 2}`,
    );
    expect(JSON.parse(extracted)).toEqual({ summary: "ok", count: 2 });
  });

  it("REGRESSION: extractJsonString strips trailing prose containing braces after valid JSON", () => {
    const withLeadingAndTrailingProse = extractJsonString(
      `Here is the output:\n{"summary": "ok", "count": 2}\nNote: replaced {placeholder} values.`,
    );
    expect(JSON.parse(withLeadingAndTrailingProse)).toEqual({
      summary: "ok",
      count: 2,
    });

    const startingWithJsonAndTrailingProse = extractJsonString(
      `{"summary": "ok", "count": 2}\nHope {this} helps!`,
    );
    expect(JSON.parse(startingWithJsonAndTrailingProse)).toEqual({
      summary: "ok",
      count: 2,
    });
  });

  it("REGRESSION: extractJsonString handles markdown-fenced JSON containing backticks inside string values", () => {
    const payload = { summary: "Use ```ts\nconst x = 1;\n```", count: 1 };
    const extracted = extractJsonString(
      "```json\n" + JSON.stringify(payload) + "\n```",
    );
    expect(JSON.parse(extracted)).toEqual(payload);
  });

  it("handles 429 error shapes from both SDKs (nested error.status, numeric code: 429)", async () => {
    const schema = z.object({ ok: z.boolean() });
    const nestedErr = { error: { status: 429, message: "Too Many Requests" } };
    const codeErr = Object.assign(new Error("Rate limit"), { code: 429 });

    const res1 = await callStructuredLLM({
      role: "mastermind",
      preferProvider: "groq",
      systemPrompt: "sys",
      userPrompt: "usr",
      schema,
      groqClient: {
        chat: {
          completions: {
            create: async () => {
              throw nestedErr;
            },
          },
        },
      },
      geminiClient: {
        models: { generateContent: async () => ({ text: '{"ok": true}' }) },
      },
      deterministicGenerator: () => ({ ok: false }),
    });
    expect(res1.provider).toBe("gemini");
    expect(res1.fallbackUsed).toBe(true);

    const res2 = await callStructuredLLM({
      role: "workhorse",
      preferProvider: "gemini",
      systemPrompt: "sys",
      userPrompt: "usr",
      schema,
      geminiClient: {
        models: {
          generateContent: async () => {
            throw codeErr;
          },
        },
      },
      groqClient: {
        chat: {
          completions: {
            create: async () => ({
              choices: [{ message: { content: '{"ok": true}' } }],
            }),
          },
        },
      },
      deterministicGenerator: () => ({ ok: false }),
    });
    expect(res2.provider).toBe("groq");
    expect(res2.fallbackUsed).toBe(true);
  });

  it("REGRESSION: callStructuredLLM enforces timeoutMs even when provider client ignores AbortSignal", async () => {
    const schema = z.object({ ok: z.boolean() });
    const start = Date.now();
    const res = await callStructuredLLM({
      role: "mastermind",
      preferProvider: "groq",
      systemPrompt: "sys",
      userPrompt: "usr",
      schema,
      timeoutMs: 80,
      groqClient: {
        chat: {
          completions: {
            create: () => new Promise(() => {}),
          },
        },
      },
      geminiClient: {
        models: {
          generateContent: async () => ({ text: '{"ok": true}' }),
        },
      },
      deterministicGenerator: () => ({ ok: false }),
    });
    expect(Date.now() - start).toBeLessThan(1000);
    expect(res.provider).toBe("gemini");
  }, 2000);

  // 3. Auth & Security
  it("fails closed on empty/whitespace AUTH_SECRET in production and rejects malformed cookies", () => {
    const origEnv = { ...process.env };
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.AUTH_SECRET = "   ";
      expect(() => getAuthSecret()).toThrow(/AUTH_SECRET/i);
      delete process.env.AUTH_SECRET;
      expect(() => getAuthSecret()).toThrow(/AUTH_SECRET/i);
    } finally {
      process.env = origEnv;
    }

    const secret = "test-secret-32-chars-minimum-length";
    const token = signSessionToken(
      { userId: 1, email: "a@b.com", name: "Alice" },
      { secret, nowMs: 1_000_000, ttlMs: 10_000 },
    );

    expect(verifySessionToken(token, { secret, nowMs: 1_009_999 })).not.toBeNull();
    expect(verifySessionToken(token, { secret, nowMs: 1_010_000 })).toBeNull();

    const malformed = [
      "",
      "abc",
      "a.b.c",
      ".sig",
      "payload.",
      `${token}x`,
      token.slice(0, -1),
      Buffer.from("[1,2,3]").toString("base64url") + "." + token.split(".")[1],
      Buffer.from(
        JSON.stringify({ userId: -1, email: "a@b.com", name: "A", exp: 9999999999 }),
      ).toString("base64url") + ".deadbeef",
    ];
    for (const bad of malformed) {
      expect(verifySessionToken(bad, { secret, nowMs: 1_000_000 })).toBeNull();
    }

    const hash = hashPassword("Secret123!");
    expect(verifyPassword("Secret123!", hash)).toBe(true);
    expect(verifyPassword("Secret123!", hash.slice(0, -1))).toBe(false);
    expect(verifyPassword("", hash)).toBe(false);
    expect(verifyPassword("Secret123!", "nocolon")).toBe(false);
    expect(verifyPassword("Secret123!", "salt:zzzz")).toBe(false);
  });

  // 4. Concurrency & RSVP
  it("handles SQLi strings, casing/whitespace duplicates, seatLimit = 1 under 50 concurrent RSVPs, organizer approval race, and double check-in", async () => {
    const eventRow = {
      id: 1,
      userId: 99,
      slug: "race-event",
      seatLimit: 1,
      requireApproval: false,
    };
    const regs: Array<{
      id: number;
      eventId: number;
      guestName: string;
      guestEmail: string;
      status: "PENDING" | "APPROVED" | "REJECTED" | "WAITLIST";
      ticketCode: string;
      checkedInAt: Date | null;
    }> = [];
    let nextId = 1;
    let lockChain = Promise.resolve();
    const withLock = async <T>(fn: () => Promise<T>): Promise<T> => {
      let rel!: () => void;
      const gate = new Promise<void>((r) => (rel = r));
      const prev = lockChain;
      lockChain = prev.then(() => gate);
      await prev;
      try {
        return await fn();
      } finally {
        rel();
      }
    };

    const rsvpExec: RsvpBatchExecutor = {
      async runTransaction(statements) {
        return withLock(async () => {
          await Promise.resolve();
          const [s1, s2] = statements;
          const slug = String(s1.params[0]);
          if (slug !== eventRow.slug) return [[], []];
          const s1Rows = [
            {
              id: eventRow.id,
              seat_limit: eventRow.seatLimit,
              require_approval: eventRow.requireApproval,
            },
          ];
          const guestName = String(s2.params[1]);
          const guestEmail = String(s2.params[2]).toLowerCase();
          const ticketCode = String(s2.params[4]);
          if (
            regs.some(
              (r) => r.eventId === eventRow.id && r.guestEmail.toLowerCase() === guestEmail,
            )
          ) {
            return [s1Rows, []];
          }
          const approved = regs.filter(
            (r) => r.eventId === eventRow.id && r.status === "APPROVED",
          ).length;
          const status =
            approved >= eventRow.seatLimit
              ? "WAITLIST"
              : eventRow.requireApproval
                ? "PENDING"
                : "APPROVED";
          const created = {
            id: nextId++,
            eventId: eventRow.id,
            guestName,
            guestEmail,
            status,
            ticketCode,
            checkedInAt: null,
          } as const;
          regs.push({ ...created });
          return [
            s1Rows,
            [
              {
                id: created.id,
                status: created.status,
                ticket_code: created.ticketCode,
                guest_name: created.guestName,
                guest_email: created.guestEmail,
              },
            ],
          ];
        });
      },
      async findExistingRegistration(eventId: number, guestEmail: string) {
        const f = regs.find(
          (r) =>
            r.eventId === eventId &&
            r.guestEmail.toLowerCase() === guestEmail.trim().toLowerCase(),
        );
        return f
          ? {
              id: f.id,
              status: f.status,
              ticketCode: f.ticketCode,
              guestName: f.guestName,
              guestEmail: f.guestEmail,
            }
          : null;
      },
    };

    const tasks = Array.from({ length: 50 }, (_, i) =>
      executeAtomicRsvp(rsvpExec, {
        slug: "race-event",
        guestName: i === 0 ? "Robert'); DROP TABLE registrations;--" : `Guest ${i}`,
        guestEmail:
          i < 2
            ? i === 0
              ? "Alice@Example.com"
              : "  alice@example.com "
            : `g${i}@example.com`,
      }),
    );
    const results = await Promise.all(tasks);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(regs.filter((r) => r.status === "APPROVED")).toHaveLength(1);
    expect(regs.filter((r) => r.guestEmail === "alice@example.com")).toHaveLength(1);

    // Organizer approval racing with public RSVP on seatLimit=5
    eventRow.seatLimit = 5;
    regs.length = 0;
    for (let k = 1; k <= 3; k++) {
      regs.push({
        id: nextId++,
        eventId: eventRow.id,
        guestName: `Pending ${k}`,
        guestEmail: `pending${k}@example.com`,
        status: "PENDING",
        ticketCode: `ORG-P${k}`,
        checkedInAt: null,
      });
    }
    const approveExec: ApproveRegistrationExecutor = {
      async runTransaction(statements) {
        return withLock(async () => {
          await Promise.resolve();
          const [s1, s2] = statements;
          if (Number(s1.params[0]) !== eventRow.id || Number(s1.params[1]) !== eventRow.userId)
            return [[], []];
          const regId = Number(s2.params[0]);
          const target = regs.find((r) => r.id === regId && r.eventId === eventRow.id);
          if (!target) return [[{ id: eventRow.id }], []];
          const otherApproved = regs.filter(
            (r) => r.eventId === eventRow.id && r.status === "APPROVED" && r.id !== regId,
          ).length;
          if (otherApproved >= eventRow.seatLimit) return [[{ id: eventRow.id }], []];
          target.status = "APPROVED";
          return [[{ id: eventRow.id }], [{ id: target.id, status: target.status }]];
        });
      },
    };

    await Promise.all([
      ...regs.map((r) =>
        executeApproveRegistration(approveExec, {
          eventId: eventRow.id,
          userId: eventRow.userId,
          registrationId: r.id,
        }),
      ),
      ...Array.from({ length: 10 }, (_, idx) =>
        executeAtomicRsvp(rsvpExec, {
          slug: "race-event",
          guestName: `Racer ${idx}`,
          guestEmail: `racer${idx}@example.com`,
        }),
      ),
    ]);
    expect(regs.filter((r) => r.status === "APPROVED")).toHaveLength(5);

    const approvedTicket = regs.find((r) => r.status === "APPROVED")!;
    const checkInExec = {
      async verifyEventOwner(eid: number, uid: number) {
        return eid === eventRow.id && uid === eventRow.userId;
      },
      async atomicCheckIn(eid: number, code: string) {
        const r = regs.find(
          (x) =>
            x.eventId === eid &&
            x.ticketCode === code &&
            x.status === "APPROVED" &&
            x.checkedInAt === null,
        );
        if (!r) return null;
        r.checkedInAt = new Date();
        return { id: r.id, guestName: r.guestName, checkedInAt: r.checkedInAt };
      },
      async findRegistrationByTicket(eid: number, code: string) {
        const r = regs.find((x) => x.eventId === eid && x.ticketCode === code);
        return r
          ? {
              id: r.id,
              guestName: r.guestName,
              status: r.status,
              checkedInAt: r.checkedInAt,
            }
          : null;
      },
    };
    const [scan1, scan2] = await Promise.all([
      executeCheckInGuest(checkInExec, {
        eventId: eventRow.id,
        userId: eventRow.userId,
        ticketCode: approvedTicket.ticketCode.toLowerCase(),
      }),
      executeCheckInGuest(checkInExec, {
        eventId: eventRow.id,
        userId: eventRow.userId,
        ticketCode: approvedTicket.ticketCode,
      }),
    ]);
    expect([scan1.ok, scan2.ok].filter(Boolean)).toHaveLength(1);
    expect([scan1, scan2].find((s) => !s.ok)).toMatchObject({
      ok: false,
      code: "ALREADY_CHECKED_IN",
    });
  });

  // 5. SSE Stream & Presets
  it("runs all DEMO_EVENT_PRESETS through PlanRequestSchema, runThreeAgentPlan, runDeterministicGuardrails, and SSE stream", async () => {
    expect(DEMO_EVENT_PRESETS).toHaveLength(3);
    for (const preset of DEMO_EVENT_PRESETS) {
      const window = getPresetTimeWindow(preset, new Date("2026-12-09T10:00:00Z"));
      const reqPayload = {
        prompt: preset.prompt,
        venueId: 1,
        title: preset.title,
        eventType: preset.eventType,
        startTime: window.startTime,
        endTime: window.endTime,
        totalBudget: preset.totalBudget,
        seatLimit: preset.seatLimit,
        requireApproval: preset.requireApproval,
      };
      const parsed = PlanRequestSchema.safeParse(reqPayload);
      expect(parsed.success).toBe(true);
      if (!parsed.success) continue;

      const startDate = new Date(parsed.data.startTime);
      const endDate = new Date(parsed.data.endTime);

      const planResult = await runThreeAgentPlan(
        {
          prompt: parsed.data.prompt,
          title: parsed.data.title,
          eventType: parsed.data.eventType,
          startTime: startDate,
          endTime: endDate,
          totalBudget: parsed.data.totalBudget,
          seatLimit: parsed.data.seatLimit,
          requireApproval: parsed.data.requireApproval,
          venue: {
            id: 1,
            name: preset.recommendedVenueHint,
            address: "Campus",
            capacity: Math.max(250, preset.seatLimit),
            amenities: ["Wi-Fi", "AV"],
          },
          existingVenueEvents: [],
        },
        {
          callLLM: offlineCallLLM,
        },
      );

      expect(planResult.auditLog.guardrailViolationsFinal).toHaveLength(0);
      const guard = runDeterministicGuardrails({
        totalBudget: parsed.data.totalBudget,
        seatLimit: parsed.data.seatLimit,
        venueCapacity: Math.max(250, preset.seatLimit),
        venueName: preset.recommendedVenueHint,
        eventStart: startDate,
        eventEnd: endDate,
        existingVenueEvents: [],
        scheduleItems: planResult.plan.scheduleItems,
        budgetItems: planResult.plan.budgetItems,
      });
      expect(guard.passed).toBe(true);

      const sseRes = await handlePlanPost(
        new Request("http://localhost:3000/api/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(reqPayload),
        }),
        {
          getSessionUser: async () => ({
            userId: 1,
            email: "demo@organise.app",
            name: "Demo",
            exp: Date.now() + 60000,
          }),
          findVenueByIdForUser: async () => ({
            id: 1,
            name: preset.recommendedVenueHint,
            address: "Campus",
            capacity: Math.max(250, preset.seatLimit),
            amenities: ["Wi-Fi"],
          }),
          findVenueEventsForUser: async () => [],
          persistPlannedEvent: async (input) => ({ eventId: 42, slug: input.slug }),
          agentDeps: {
            callLLM: offlineCallLLM,
          },
        },
      );
      expect(sseRes.status).toBe(200);
      const text = await sseRes.text();
      expect(text).toContain('"type":"complete"');
    }
  });
});
