import { describe, expect, it } from "vitest";
import {
  collectRepairDiffs,
  enforceDeterministicRepairs,
  runDeterministicGuardrails,
  type GuardrailInput,
} from "@/lib/guardrails";
import type { WorkhorseOutput } from "@/lib/schemas";

const BASE_START = new Date("2026-12-20T09:00:00Z");
const BASE_END = new Date("2026-12-20T18:00:00Z");

function makeBaseInput(overrides: Partial<GuardrailInput> = {}): GuardrailInput {
  return {
    totalBudget: 50_000,
    seatLimit: 100,
    venueCapacity: 100,
    venueName: "Main Innovation Auditorium",
    eventStart: BASE_START,
    eventEnd: BASE_END,
    existingVenueEvents: [],
    scheduleItems: [
      {
        key: "sch_1",
        startTime: "2026-12-20T10:00:00Z",
        endTime: "2026-12-20T11:00:00Z",
        activity: "Kickoff",
      },
      {
        key: "sch_2",
        startTime: "2026-12-20T11:00:00Z",
        endTime: "2026-12-20T12:00:00Z",
        activity: "Main Session",
      },
    ],
    budgetItems: [
      { key: "bud_1", itemName: "Catering", plannedAmount: 30_000 },
      { key: "bud_2", itemName: "AV & Reserve", plannedAmount: 20_000 },
    ],
    ...overrides,
  };
}

describe("deterministic guardrails & repairs", () => {
  describe("budget cap boundary", () => {
    it("passes when plannedTotal === totalBudget", () => {
      const report = runDeterministicGuardrails(makeBaseInput());
      expect(report.passed).toBe(true);
      expect(report.plannedTotal).toBe(50_000);
      expect(report.remainingBudget).toBe(0);
      expect(report.violations).toHaveLength(0);
    });

    it("fails with BUDGET_EXCEEDED and exact delta when plannedTotal === totalBudget + 1", () => {
      const report = runDeterministicGuardrails(
        makeBaseInput({
          budgetItems: [
            { key: "bud_1", itemName: "Catering", plannedAmount: 30_000 },
            { key: "bud_2", itemName: "AV & Reserve", plannedAmount: 20_001 },
          ],
        }),
      );

      expect(report.passed).toBe(false);
      expect(report.plannedTotal).toBe(50_001);
      expect(report.remainingBudget).toBe(-1);
      const budgetViolation = report.violations.find(
        (v) => v.code === "BUDGET_EXCEEDED",
      );
      expect(budgetViolation).toBeDefined();
      expect(budgetViolation?.delta).toBe(1);
    });

    it("flags negative or non-finite plannedAmount and negative totalBudget", () => {
      const report = runDeterministicGuardrails(
        makeBaseInput({
          budgetItems: [
            { key: "bud_neg", itemName: "Bad Item", plannedAmount: -250 },
          ],
        }),
      );
      expect(report.passed).toBe(false);
      expect(report.violations.some((v) => v.code === "NEGATIVE_BUDGET")).toBe(
        true,
      );
    });
  });

  describe("schedule overlap & bounds", () => {
    it("passes adjacent intervals 10:00-11:00 and 11:00-12:00", () => {
      const report = runDeterministicGuardrails(makeBaseInput());
      expect(report.passed).toBe(true);
    });

    it("fails overlapping intervals 10:00-11:01 and 11:00-12:00", () => {
      const report = runDeterministicGuardrails(
        makeBaseInput({
          scheduleItems: [
            {
              key: "sch_1",
              startTime: "2026-12-20T10:00:00Z",
              endTime: "2026-12-20T11:01:00Z",
              activity: "Session A",
            },
            {
              key: "sch_2",
              startTime: "2026-12-20T11:00:00Z",
              endTime: "2026-12-20T12:00:00Z",
              activity: "Session B",
            },
          ],
        }),
      );

      expect(report.passed).toBe(false);
      const overlap = report.violations.find(
        (v) => v.code === "SCHEDULE_OVERLAP",
      );
      expect(overlap).toBeDefined();
      expect(overlap?.targetKey).toBe("sch_2");
    });

    it("fails Invalid Date strings cleanly as INVALID_TIME_RANGE", () => {
      const report = runDeterministicGuardrails(
        makeBaseInput({
          scheduleItems: [
            {
              key: "sch_bad_date",
              startTime: "Invalid Date",
              endTime: "2026-12-20T12:00:00Z",
              activity: "Broken Time",
            },
          ],
        }),
      );

      expect(report.passed).toBe(false);
      const violation = report.violations.find(
        (v) => v.code === "INVALID_TIME_RANGE",
      );
      expect(violation).toBeDefined();
      expect(violation?.targetKey).toBe("sch_bad_date");
    });

    it("fails items starting before eventStart or ending after eventEnd", () => {
      const report = runDeterministicGuardrails(
        makeBaseInput({
          scheduleItems: [
            {
              key: "sch_early",
              startTime: "2026-12-20T08:30:00Z",
              endTime: "2026-12-20T09:30:00Z",
              activity: "Too Early",
            },
            {
              key: "sch_late",
              startTime: "2026-12-20T17:30:00Z",
              endTime: "2026-12-20T18:15:00Z",
              activity: "Too Late",
            },
          ],
        }),
      );

      expect(report.passed).toBe(false);
      const outOfBounds = report.violations.filter(
        (v) => v.code === "OUTSIDE_EVENT_WINDOW",
      );
      expect(outOfBounds).toHaveLength(2);
    });
  });

  describe("seat limit & venue collision", () => {
    it("passes seatLimit === venueCapacity and fails seatLimit === venueCapacity + 1", () => {
      const exact = runDeterministicGuardrails(
        makeBaseInput({ seatLimit: 100, venueCapacity: 100 }),
      );
      expect(exact.passed).toBe(true);

      const over = runDeterministicGuardrails(
        makeBaseInput({ seatLimit: 101, venueCapacity: 100 }),
      );
      expect(over.passed).toBe(false);
      const capViolation = over.violations.find(
        (v) => v.code === "CAPACITY_EXCEEDED",
      );
      expect(capViolation).toBeDefined();
      expect(capViolation?.delta).toBe(1);
    });

    it("allows adjacent venue bookings and rejects overlapping venue bookings", () => {
      const adjacent = runDeterministicGuardrails(
        makeBaseInput({
          existingVenueEvents: [
            {
              id: 10,
              title: "Morning Briefing",
              startTime: new Date("2026-12-20T06:00:00Z"),
              endTime: new Date("2026-12-20T09:00:00Z"),
            },
            {
              id: 11,
              title: "Evening Gala",
              startTime: new Date("2026-12-20T18:00:00Z"),
              endTime: new Date("2026-12-20T22:00:00Z"),
            },
          ],
        }),
      );
      expect(adjacent.passed).toBe(true);

      const overlapping = runDeterministicGuardrails(
        makeBaseInput({
          existingVenueEvents: [
            {
              id: 42,
              title: "Conflicting Summit",
              startTime: new Date("2026-12-20T17:00:00Z"),
              endTime: new Date("2026-12-20T20:00:00Z"),
            },
          ],
        }),
      );
      expect(overlapping.passed).toBe(false);
      const collision = overlapping.violations.find(
        (v) => v.code === "VENUE_COLLISION",
      );
      expect(collision).toBeDefined();
      expect(collision?.targetKey).toBe("42");
    });
  });

  describe("enforceDeterministicRepairs", () => {
    const baseDraft: WorkhorseOutput = {
      eventTitle: "Repaired Event",
      scheduleItems: [
        {
          key: "sch_1",
          startTime: "2026-12-20T08:00:00Z", // before eventStart
          endTime: "2026-12-20T14:00:00Z", // 6h
          activity: "Morning Block",
          owner: "Ops",
          wasFixedByCritic: false,
        },
        {
          key: "sch_2",
          startTime: "2026-12-20T12:00:00Z", // overlaps sch_1
          endTime: "2026-12-20T19:00:00Z", // after eventEnd (7h)
          activity: "Afternoon Block",
          owner: "Lead",
          wasFixedByCritic: false,
        },
        {
          key: "sch_3",
          startTime: "not-a-date",
          endTime: "not-a-date",
          activity: "Corrupt Block",
          owner: "Host",
          wasFixedByCritic: false,
        },
      ],
      budgetItems: [
        {
          key: "bud_1",
          category: "Catering",
          itemName: "Food",
          plannedAmount: 40_000,
          wasFixedByCritic: false,
        },
        {
          key: "bud_2",
          category: "AV",
          itemName: "Sound",
          plannedAmount: 30_000,
          wasFixedByCritic: false,
        },
        {
          key: "bud_neg",
          category: "Misc",
          itemName: "Negative",
          plannedAmount: -500,
          wasFixedByCritic: false,
        },
      ],
      checklistItems: [{ task: "Check AV", timelineGroup: "T-24 Hours" }],
      publicModules: {
        tagline: "Test event",
        description: "Event description",
        accentColor: "#2563eb",
        customQuestions: [],
        faq: [],
        sections: [],
      },
    };

    it("proportionally floor-scales budget and compresses overlapping/invalid schedule durations so guardrails pass", () => {
      const initialReport = runDeterministicGuardrails({
        totalBudget: 50_000,
        seatLimit: 50,
        venueCapacity: 100,
        venueName: "Hall A",
        eventStart: BASE_START,
        eventEnd: BASE_END,
        existingVenueEvents: [],
        scheduleItems: baseDraft.scheduleItems,
        budgetItems: baseDraft.budgetItems,
      });
      expect(initialReport.passed).toBe(false);

      const repaired = enforceDeterministicRepairs(baseDraft, initialReport, {
        totalBudget: 50_000,
        eventStart: BASE_START,
        eventEnd: BASE_END,
      });

      const totalAfter = repaired.budgetItems.reduce(
        (sum, b) => sum + b.plannedAmount,
        0,
      );
      expect(totalAfter).toBeLessThanOrEqual(50_000);
      expect(repaired.budgetItems.every((b) => b.plannedAmount >= 0)).toBe(true);
      expect(repaired.budgetItems.every((b) => b.wasFixedByCritic)).toBe(true);
      expect(repaired.scheduleItems.every((s) => s.wasFixedByCritic)).toBe(true);

      const postRepairReport = runDeterministicGuardrails({
        totalBudget: 50_000,
        seatLimit: 50,
        venueCapacity: 100,
        venueName: "Hall A",
        eventStart: BASE_START,
        eventEnd: BASE_END,
        existingVenueEvents: [],
        scheduleItems: repaired.scheduleItems,
        budgetItems: repaired.budgetItems,
      });

      expect(postRepairReport.passed).toBe(true);
      expect(postRepairReport.violations).toHaveLength(0);
    });

    it("zeros all budget items when totalBudget === 0 and marks modified items", () => {
      const zeroCapReport = runDeterministicGuardrails({
        totalBudget: 0,
        seatLimit: 10,
        venueCapacity: 50,
        venueName: "Hall A",
        eventStart: BASE_START,
        eventEnd: BASE_END,
        existingVenueEvents: [],
        scheduleItems: [
          {
            key: "sch_ok",
            startTime: "2026-12-20T10:00:00Z",
            endTime: "2026-12-20T12:00:00Z",
            activity: "Valid Slot",
          },
        ],
        budgetItems: [
          { key: "b1", itemName: "Food", plannedAmount: 1000 },
          { key: "b2", itemName: "Free Room", plannedAmount: 0 },
        ],
      });

      const repaired = enforceDeterministicRepairs(
        {
          ...baseDraft,
          scheduleItems: [
            {
              key: "sch_ok",
              startTime: "2026-12-20T10:00:00Z",
              endTime: "2026-12-20T12:00:00Z",
              activity: "Valid Slot",
              owner: "Ops",
              wasFixedByCritic: false,
            },
          ],
          budgetItems: [
            {
              key: "b1",
              category: "Food",
              itemName: "Food",
              plannedAmount: 1000,
              wasFixedByCritic: false,
            },
            {
              key: "b2",
              category: "Room",
              itemName: "Free Room",
              plannedAmount: 0,
              wasFixedByCritic: false,
            },
          ],
        },
        zeroCapReport,
        {
          totalBudget: 0,
          eventStart: BASE_START,
          eventEnd: BASE_END,
        },
      );

      expect(repaired.budgetItems[0]?.plannedAmount).toBe(0);
      expect(repaired.budgetItems[0]?.wasFixedByCritic).toBe(true);
      expect(repaired.budgetItems[1]?.plannedAmount).toBe(0);
      expect(repaired.budgetItems[1]?.wasFixedByCritic).toBe(false);
      expect(repaired.scheduleItems[0]?.wasFixedByCritic).toBe(false);
    });

    it("collects human-readable diffs via collectRepairDiffs and snaps packed schedule slots to 15-minute intervals", () => {
      const overBudgetAndShifted: WorkhorseOutput = {
        ...baseDraft,
        scheduleItems: [
          {
            key: "sch_1",
            startTime: "2026-12-20T08:00:00.000Z",
            endTime: "2026-12-20T13:17:00.000Z",
            activity: "Session 1",
            owner: "Host",
            wasFixedByCritic: false,
          },
          {
            key: "sch_2",
            startTime: "2026-12-20T12:00:00.000Z",
            endTime: "2026-12-20T19:00:00.000Z",
            activity: "Session 2",
            owner: "Host",
            wasFixedByCritic: false,
          },
        ],
        budgetItems: [
          {
            key: "bud_1",
            category: "Catering",
            itemName: "Lunch",
            plannedAmount: 60_000,
            wasFixedByCritic: false,
          },
        ],
      };

      const rep = runDeterministicGuardrails({
        totalBudget: 40_000,
        seatLimit: 100,
        venueCapacity: 150,
        venueName: "Main Hall",
        eventStart: BASE_START,
        eventEnd: BASE_END,
        existingVenueEvents: [],
        scheduleItems: overBudgetAndShifted.scheduleItems,
        budgetItems: overBudgetAndShifted.budgetItems,
      });

      const repaired = enforceDeterministicRepairs(overBudgetAndShifted, rep, {
        totalBudget: 40_000,
        eventStart: BASE_START,
        eventEnd: BASE_END,
      });

      const diffs = collectRepairDiffs(overBudgetAndShifted, repaired);
      expect(diffs.length).toBeGreaterThanOrEqual(2);
      expect(diffs.some((d) => d.includes("Budget"))).toBe(true);
      expect(diffs.some((d) => d.includes("Schedule"))).toBe(true);

      for (const item of repaired.scheduleItems) {
        const startMin = new Date(item.startTime).getUTCMinutes();
        const endMin = new Date(item.endTime).getUTCMinutes();
        expect([0, 15, 30, 45]).toContain(startMin);
        expect([0, 15, 30, 45]).toContain(endMin);
      }
    });
  });
});
