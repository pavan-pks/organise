import { describe, expect, it, vi } from "vitest";
import {
  MAX_AGENT_ITERATIONS,
  PreFlightValidationError,
  runThreeAgentPlan,
  type ThreeAgentInput,
} from "@/lib/agents";
import { runDeterministicGuardrails } from "@/lib/guardrails";
import type { CallStructuredLLMOptions, StructuredLLMResult } from "@/lib/llm";
import type {
  DevilsAdvocateOutput,
  MastermindOutput,
  SSEEvent,
  WorkhorseOutput,
} from "@/lib/schemas";

function makeBaseInput(overrides: Partial<ThreeAgentInput> = {}): ThreeAgentInput {
  return {
    prompt: "Organize a 1-Day Web Workshop with coffee, lunch, and demos.",
    title: "1-Day Web Workshop",
    eventType: "workshop",
    startTime: new Date("2026-12-22T09:00:00Z"),
    endTime: new Date("2026-12-22T17:00:00Z"),
    totalBudget: 30_000,
    seatLimit: 45,
    requireApproval: false,
    venue: {
      id: 3,
      name: "Lab 302 Workshop Studio",
      address: "Block C, 3rd Floor",
      capacity: 60,
      amenities: ["Projector", "High-Speed Wi-Fi"],
    },
    existingVenueEvents: [],
    ...overrides,
  };
}

const sampleMastermind: MastermindOutput = {
  summary: "Balanced 1-day web workshop strategy",
  budgetCaps: [
    { category: "Catering", maxAmount: 15000 },
    { category: "AV & Kits", maxAmount: 12000 },
    { category: "Contingency", maxAmount: 3000 },
  ],
  recommendedModuleKeys: ["prerequisites", "learning_outcomes"],
  executionSubtasks: ["Verify projector & power strips"],
  riskHypotheses: ["Catering overrun"],
};

const badIter1Workhorse: WorkhorseOutput = {
  eventTitle: "1-Day Web Workshop",
  scheduleItems: [
    {
      key: "sch_setup",
      startTime: "2026-12-22T09:00:00Z",
      endTime: "2026-12-22T10:30:00Z",
      activity: "Lab Setup & Check-In",
      owner: "AV Lead",
      wasFixedByCritic: false,
    },
    {
      key: "sch_session1",
      startTime: "2026-12-22T10:00:00Z", // overlaps sch_setup
      endTime: "2026-12-22T13:00:00Z",
      activity: "Next.js Hands-On Session",
      owner: "Instructor",
      wasFixedByCritic: false,
    },
  ],
  budgetItems: [
    {
      key: "bud_catering",
      category: "Catering",
      itemName: "Lunch & Coffee",
      plannedAmount: 22_000,
      wasFixedByCritic: false,
    },
    {
      key: "bud_kits",
      category: "AV & Kits",
      itemName: "Certificates & Kits",
      plannedAmount: 15_000, // 22k + 15k = 37k > 30k cap!
      wasFixedByCritic: false,
    },
  ],
  checklistItems: [{ task: "Test Wi-Fi", timelineGroup: "T-24 Hours" }],
  publicModules: {
    tagline: "Hands-on web engineering",
    description: "Full-day workshop",
    accentColor: "#059669",
    customQuestions: [],
    faq: [],
    sections: [],
  },
};

const fixedIter2Workhorse: WorkhorseOutput = {
  ...badIter1Workhorse,
  scheduleItems: [
    {
      key: "sch_setup",
      startTime: "2026-12-22T09:00:00Z",
      endTime: "2026-12-22T10:00:00Z",
      activity: "Lab Setup & Check-In",
      owner: "AV Lead",
      wasFixedByCritic: true,
    },
    {
      key: "sch_session1",
      startTime: "2026-12-22T10:00:00Z",
      endTime: "2026-12-22T16:30:00Z",
      activity: "Next.js Hands-On Session",
      owner: "Instructor",
      wasFixedByCritic: false,
    },
    {
      key: "sch_teardown",
      startTime: "2026-12-22T16:30:00Z",
      endTime: "2026-12-22T17:00:00Z",
      activity: "Room Cleanup & Teardown",
      owner: "Ops Lead",
      wasFixedByCritic: true,
    },
  ],
  budgetItems: [
    {
      key: "bud_catering",
      category: "Catering",
      itemName: "Lunch & Coffee",
      plannedAmount: 15_000,
      wasFixedByCritic: true,
    },
    {
      key: "bud_kits",
      category: "AV & Kits",
      itemName: "Certificates & Kits",
      plannedAmount: 12_000,
      wasFixedByCritic: true,
    },
    {
      key: "bud_contingency",
      category: "Contingency",
      itemName: "Contingency Reserve",
      plannedAmount: 3_000,
      wasFixedByCritic: true,
    },
  ],
};

describe("3-agent orchestration loop", () => {
  it("catches Iteration 1 budget overrun & schedule overlap, repairs in Iteration 2 with wasFixedByCritic = true", async () => {
    let workhorseCalls = 0;
    let criticCalls = 0;
    const events: SSEEvent[] = [];

    const mockCallLLM = vi.fn(
      async <T>(
        options: CallStructuredLLMOptions<T>,
      ): Promise<StructuredLLMResult<T>> => {
        if (options.role === "mastermind") {
          return {
            data: sampleMastermind as unknown as T,
            provider: "groq",
            model: "qwen/qwen3.8-27b",
            fallbackUsed: false,
            durationMs: 12,
          };
        }
        if (options.role === "workhorse") {
          workhorseCalls += 1;
          const payload = workhorseCalls === 1 ? badIter1Workhorse : fixedIter2Workhorse;
          return {
            data: payload as unknown as T,
            provider: "gemini",
            model: "gemini-3.8-flash",
            fallbackUsed: false,
            durationMs: 25,
          };
        }
        criticCalls += 1;
        const criticData: DevilsAdvocateOutput =
          criticCalls === 1
            ? {
                verdict: "NEEDS_REVISION",
                riskFindings: [
                  {
                    severity: "CRITICAL",
                    target: "budget",
                    targetKey: "bud_kits",
                    issue: "Budget exceeds ₹30,000 cap",
                    fixInstruction: "Trim catering & kits and add contingency",
                  },
                  {
                    severity: "CRITICAL",
                    target: "schedule",
                    targetKey: "sch_session1",
                    issue: "Overlaps setup block",
                    fixInstruction: "Start session after setup ends",
                  },
                ],
                overallNotes: "Needs budget and overlap fixes.",
              }
            : {
                verdict: "APPROVED",
                riskFindings: [],
                overallNotes: "All constraints satisfied.",
              };
        return {
          data: criticData as unknown as T,
          provider: "groq",
          model: "openai/gpt-oss-120b",
          fallbackUsed: false,
          durationMs: 18,
        };
      },
    );

    const input = makeBaseInput();
    const result = await runThreeAgentPlan(input, {
      callLLM: mockCallLLM as unknown as typeof import("@/lib/llm").callStructuredLLM,
      onEvent: (evt) => {
        events.push(evt);
      },
    });

    expect(result.auditLog.maxIterations).toBe(MAX_AGENT_ITERATIONS);
    expect(result.auditLog.iterationsRun).toBe(2);
    expect(workhorseCalls).toBe(2);
    expect(criticCalls).toBe(2);

    expect(
      result.auditLog.guardrailViolationsBeforeFix.some(
        (v) => v.code === "BUDGET_EXCEEDED",
      ),
    ).toBe(true);
    expect(
      result.auditLog.guardrailViolationsBeforeFix.some(
        (v) => v.code === "SCHEDULE_OVERLAP",
      ),
    ).toBe(true);
    expect(result.auditLog.guardrailViolationsFinal).toHaveLength(0);
    expect(result.auditLog.fixedItemCount).toBeGreaterThan(0);

    expect(
      result.plan.budgetItems.some((b) => b.wasFixedByCritic === true),
    ).toBe(true);
    expect(
      result.plan.scheduleItems.some((s) => s.wasFixedByCritic === true),
    ).toBe(true);

    const finalCheck = runDeterministicGuardrails({
      totalBudget: input.totalBudget,
      seatLimit: input.seatLimit,
      venueCapacity: input.venue.capacity,
      venueName: input.venue.name,
      eventStart: input.startTime,
      eventEnd: input.endTime,
      existingVenueEvents: input.existingVenueEvents,
      scheduleItems: result.plan.scheduleItems,
      budgetItems: result.plan.budgetItems,
    });
    expect(finalCheck.passed).toBe(true);
    expect(events.some((e) => e.type === "stage" && e.agent === "critic")).toBe(
      true,
    );
  });

  it("caps strictly at maxIterations = 2 and enforces deterministic repairs if Iteration 2 still fails guardrails", async () => {
    let workhorseCalls = 0;
    let criticCalls = 0;

    const mockCallLLM = vi.fn(
      async <T>(
        options: CallStructuredLLMOptions<T>,
      ): Promise<StructuredLLMResult<T>> => {
        if (options.role === "mastermind") {
          return {
            data: sampleMastermind as unknown as T,
            provider: "groq",
            model: "qwen/qwen3.8-27b",
            fallbackUsed: false,
            durationMs: 10,
          };
        }
        if (options.role === "workhorse") {
          workhorseCalls += 1;
          // Stubbornly returns bad draft in BOTH iterations
          return {
            data: badIter1Workhorse as unknown as T,
            provider: "gemini",
            model: "gemini-3.8-flash",
            fallbackUsed: false,
            durationMs: 10,
          };
        }
        criticCalls += 1;
        // Critic rejects in BOTH iterations
        const criticReject: DevilsAdvocateOutput = {
          verdict: "NEEDS_REVISION",
          riskFindings: [
            {
              severity: "CRITICAL",
              target: "budget",
              issue: "Still over budget",
              fixInstruction: "Reduce amounts",
            },
          ],
          overallNotes: "Still failing.",
        };
        return {
          data: criticReject as unknown as T,
          provider: "groq",
          model: "openai/gpt-oss-120b",
          fallbackUsed: false,
          durationMs: 10,
        };
      },
    );

    const input = makeBaseInput();
    const result = await runThreeAgentPlan(input, {
      callLLM: mockCallLLM as unknown as typeof import("@/lib/llm").callStructuredLLM,
    });

    expect(workhorseCalls).toBe(2);
    expect(criticCalls).toBe(2);
    expect(result.auditLog.iterationsRun).toBe(2);
    expect(result.auditLog.maxIterations).toBe(2);
    expect(result.auditLog.guardrailViolationsFinal).toHaveLength(0);

    const finalCheck = runDeterministicGuardrails({
      totalBudget: input.totalBudget,
      seatLimit: input.seatLimit,
      venueCapacity: input.venue.capacity,
      venueName: input.venue.name,
      eventStart: input.startTime,
      eventEnd: input.endTime,
      existingVenueEvents: input.existingVenueEvents,
      scheduleItems: result.plan.scheduleItems,
      budgetItems: result.plan.budgetItems,
    });
    expect(finalCheck.passed).toBe(true);
    expect(result.auditLog.fixedItemCount).toBeGreaterThan(0);
  });

  it("aborts pre-flight on venue collision or over-capacity before invoking any LLM", async () => {
    const mockCallLLM = vi.fn();
    const emittedCollision: SSEEvent[] = [];

    await expect(
      runThreeAgentPlan(
        makeBaseInput({
          existingVenueEvents: [
            {
              id: 77,
              title: "Existing AI Bootcamp",
              startTime: new Date("2026-12-22T11:00:00Z"),
              endTime: new Date("2026-12-22T15:00:00Z"),
            },
          ],
        }),
        {
          callLLM: mockCallLLM as unknown as typeof import("@/lib/llm").callStructuredLLM,
          onEvent: (e) => {
            emittedCollision.push(e);
          },
        },
      ),
    ).rejects.toMatchObject({
      name: "PreFlightValidationError",
      code: "VENUE_COLLISION",
      httpStatus: 409,
    });

    expect(mockCallLLM).not.toHaveBeenCalled();
    expect(emittedCollision).toEqual([
      expect.objectContaining({ type: "error", code: "VENUE_COLLISION" }),
    ]);

    try {
      await runThreeAgentPlan(makeBaseInput({ seatLimit: 61 }), {
        callLLM: mockCallLLM as unknown as typeof import("@/lib/llm").callStructuredLLM,
      });
      expect.unreachable("Should have thrown PreFlightValidationError");
    } catch (err) {
      expect(err).toBeInstanceOf(PreFlightValidationError);
      expect((err as PreFlightValidationError).code).toBe("CAPACITY_EXCEEDED");
      expect((err as PreFlightValidationError).httpStatus).toBe(400);
    }
    expect(mockCallLLM).not.toHaveBeenCalled();
  });
});
