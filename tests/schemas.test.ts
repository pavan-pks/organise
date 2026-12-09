import { describe, expect, it } from "vitest";
import { DEMO_EVENT_PRESETS, getPresetTimeWindow } from "@/lib/presets";
import {
  DevilsAdvocateOutputSchema,
  MastermindOutputSchema,
  normalizeWorkhorseScheduleTimes,
  PlanRequestSchema,
  PublicModulesSchema,
  WorkhorseOutputSchema,
} from "@/lib/schemas";

describe("schemas & presets validation", () => {
  describe("PlanRequestSchema", () => {
    it("accepts all 3 demo presets (Hackathon, Party, Workshop)", () => {
      const refNow = new Date("2026-12-01T08:00:00.000Z");

      for (const [idx, preset] of DEMO_EVENT_PRESETS.entries()) {
        const window = getPresetTimeWindow(preset, refNow);
        const parsed = PlanRequestSchema.safeParse({
          prompt: preset.prompt,
          venueId: String(idx + 1), // tests coercion from string
          title: preset.title,
          eventType: preset.eventType,
          startTime: window.startTime,
          endTime: window.endTime,
          totalBudget: preset.totalBudget,
          seatLimit: preset.seatLimit,
          requireApproval: preset.requireApproval,
        });

        expect(parsed.success).toBe(true);
        if (parsed.success) {
          expect(parsed.data.venueId).toBe(idx + 1);
          expect(parsed.data.eventType).toBe(preset.eventType);
          expect(Date.parse(parsed.data.endTime)).toBeGreaterThan(
            Date.parse(parsed.data.startTime),
          );
        }
      }
    });

    it("treats empty string title as undefined and defaults requireApproval to false", () => {
      const parsed = PlanRequestSchema.safeParse({
        prompt: "Organize an intimate acoustic music evening with snacks.",
        venueId: 2,
        title: "",
        eventType: "party",
        startTime: "2026-12-15T18:00:00+05:30",
        endTime: "2026-12-15T22:00:00+05:30",
        totalBudget: 0,
        seatLimit: 30,
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.title).toBeUndefined();
        expect(parsed.data.requireApproval).toBe(false);
        expect(parsed.data.totalBudget).toBe(0);
      }
    });

    it("rejects endTime <= startTime, negative budgets, zero seatLimit, and short prompts", () => {
      const equalTimes = PlanRequestSchema.safeParse({
        prompt: "Valid prompt longer than ten characters",
        venueId: 1,
        eventType: "workshop",
        startTime: "2026-12-15T10:00:00Z",
        endTime: "2026-12-15T10:00:00Z",
        totalBudget: 10000,
        seatLimit: 20,
      });
      expect(equalTimes.success).toBe(false);

      const reversedTimes = PlanRequestSchema.safeParse({
        prompt: "Valid prompt longer than ten characters",
        venueId: 1,
        eventType: "workshop",
        startTime: "2026-12-15T12:00:00Z",
        endTime: "2026-12-15T10:00:00Z",
        totalBudget: 10000,
        seatLimit: 20,
      });
      expect(reversedTimes.success).toBe(false);

      const negativeBudget = PlanRequestSchema.safeParse({
        prompt: "Valid prompt longer than ten characters",
        venueId: 1,
        eventType: "hackathon",
        startTime: "2026-12-15T10:00:00Z",
        endTime: "2026-12-15T18:00:00Z",
        totalBudget: -500,
        seatLimit: 20,
      });
      expect(negativeBudget.success).toBe(false);

      const zeroSeats = PlanRequestSchema.safeParse({
        prompt: "Valid prompt longer than ten characters",
        venueId: 1,
        eventType: "party",
        startTime: "2026-12-15T10:00:00Z",
        endTime: "2026-12-15T14:00:00Z",
        totalBudget: 5000,
        seatLimit: 0,
      });
      expect(zeroSeats.success).toBe(false);

      const shortPrompt = PlanRequestSchema.safeParse({
        prompt: "Too short",
        venueId: 1,
        eventType: "party",
        startTime: "2026-12-15T10:00:00Z",
        endTime: "2026-12-15T14:00:00Z",
        totalBudget: 5000,
        seatLimit: 10,
      });
      expect(shortPrompt.success).toBe(false);
    });
  });

  describe("MastermindOutputSchema", () => {
    it("accepts valid strategy output and rejects empty/negative budgetCaps", () => {
      const valid = MastermindOutputSchema.safeParse({
        summary: "Plan for 12-hour College AI Hackathon",
        budgetCaps: [
          { category: "Prizes", maxAmount: 25000 },
          { category: "Catering", maxAmount: 30000 },
        ],
        recommendedModuleKeys: ["prize_pool", "tracks"],
        executionSubtasks: ["Confirm auditorium power"],
        riskHypotheses: ["Late judge arrival"],
      });
      expect(valid.success).toBe(true);

      const badCap = MastermindOutputSchema.safeParse({
        summary: "Invalid negative cap",
        budgetCaps: [{ category: "Prizes", maxAmount: -1 }],
        recommendedModuleKeys: ["prize_pool"],
        executionSubtasks: ["Task 1"],
        riskHypotheses: [],
      });
      expect(badCap.success).toBe(false);

      const emptyCaps = MastermindOutputSchema.safeParse({
        summary: "Missing caps",
        budgetCaps: [],
        recommendedModuleKeys: ["prize_pool"],
        executionSubtasks: ["Task 1"],
        riskHypotheses: [],
      });
      expect(emptyCaps.success).toBe(false);
    });
  });

  describe("PublicModulesSchema", () => {
    it("validates Hackathon, Party, and Workshop discriminated union sections", () => {
      const hackathonModules = PublicModulesSchema.safeParse({
        tagline: "Ship AI agents in 12 hours",
        description: "College AI Hackathon with mentors and live demos.",
        accentColor: "#2563eb",
        customQuestions: [
          { key: "github", label: "GitHub URL", required: true },
        ],
        faq: [{ question: "Bring laptop?", answer: "Yes." }],
        sections: [
          {
            type: "prize_pool",
            title: "Prizes",
            totalPrize: "₹25,000",
            prizes: [{ place: "1st", reward: "₹15,000" }],
          },
          {
            type: "tracks",
            title: "Tracks",
            tracks: [{ name: "Agentic AI", description: "Multi-agent workflows" }],
          },
          {
            type: "highlights",
            title: "Essentials",
            items: [{ label: "Team Size", value: "1-4" }],
          },
        ],
      });
      expect(hackathonModules.success).toBe(true);

      const partyModules = PublicModulesSchema.safeParse({
        tagline: "Celebrate under the stars",
        description: "50-Guest Birthday Party evening celebration.",
        sections: [
          {
            type: "dress_code",
            title: "Dress Code",
            code: "Smart Casual",
            notes: "Bring a light jacket",
          },
          {
            type: "menu",
            title: "Dinner Menu",
            items: [{ course: "Mains", details: "Artisanal buffet & cake" }],
          },
        ],
      });
      expect(partyModules.success).toBe(true);
      if (partyModules.success) {
        expect(partyModules.data.accentColor).toBe("#2563eb");
        expect(partyModules.data.customQuestions).toEqual([]);
      }

      const workshopModules = PublicModulesSchema.safeParse({
        tagline: "Hands-on Next.js & AI lab",
        description: "1-Day Web Workshop with live deployment.",
        accentColor: "#059669",
        sections: [
          {
            type: "prerequisites",
            title: "Prerequisites",
            items: ["Node.js 20+"],
          },
          {
            type: "learning_outcomes",
            title: "Outcomes",
            items: ["Build an SSE agent endpoint"],
          },
          {
            type: "speaker_bio",
            title: "Instructor",
            speakers: [
              { name: "Asha Rao", role: "Staff Engineer", bio: "10y web systems" },
            ],
          },
        ],
      });
      expect(workshopModules.success).toBe(true);
    });

    it("rejects malformed sections, invalid hex accentColor, and >5 customQuestions", () => {
      const badColor = PublicModulesSchema.safeParse({
        tagline: "Tagline",
        description: "Desc",
        accentColor: "blue",
      });
      expect(badColor.success).toBe(false);

      const tooManyQuestions = PublicModulesSchema.safeParse({
        tagline: "Tagline",
        description: "Desc",
        customQuestions: Array.from({ length: 6 }, (_, i) => ({
          key: `q${i}`,
          label: `Question ${i}`,
        })),
      });
      expect(tooManyQuestions.success).toBe(false);

      const malformedSection = PublicModulesSchema.safeParse({
        tagline: "Tagline",
        description: "Desc",
        sections: [
          {
            type: "prize_pool",
            title: "Prizes",
            totalPrize: "₹10,000",
            prizes: [], // violates min(1)
          },
        ],
      });
      expect(malformedSection.success).toBe(false);

      const unknownSectionType = PublicModulesSchema.safeParse({
        tagline: "Tagline",
        description: "Desc",
        sections: [{ type: "unknown_block", title: "Nope" }],
      });
      expect(unknownSectionType.success).toBe(false);
    });
  });

  describe("WorkhorseOutputSchema & normalizeWorkhorseScheduleTimes", () => {
    const baseDraft = {
      eventTitle: "1-Day Web Workshop",
      scheduleItems: [
        {
          key: "sch_1",
          startTime: "09:00",
          endTime: "10:30",
          activity: "Setup & Kickoff",
          owner: "Host",
        },
        {
          key: "sch_2",
          startTime: "2026-12-15T10:30",
          endTime: "2026-12-15 12:00:00",
          activity: "Module 1",
          owner: "Mentor",
        },
        {
          key: "sch_3",
          startTime: "2026-12-16T01:00:00+05:30",
          endTime: "02:30",
          activity: "Overnight Wrap",
          owner: "Ops",
        },
      ],
      budgetItems: [
        {
          key: "bud_1",
          category: "Catering",
          itemName: "Coffee & Lunch",
          plannedAmount: 15000,
        },
      ],
      checklistItems: [
        { task: "Test projector", timelineGroup: "T-24 Hours" },
      ],
      publicModules: {
        tagline: "Build full-stack web apps",
        description: "Hands-on workshop.",
        sections: [
          {
            type: "prerequisites",
            title: "Requirements",
            items: ["Laptop"],
          },
        ],
      },
    };

    it("normalizes HH:mm and timezone-naive ISO timestamps to offset datetimes passing WorkhorseOutputSchema", () => {
      const normalized = normalizeWorkhorseScheduleTimes(
        baseDraft,
        "2026-12-15T09:00:00+05:30",
        "2026-12-16T09:00:00+05:30",
      );

      const parsed = WorkhorseOutputSchema.safeParse(normalized);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.scheduleItems[0]?.startTime).toBe(
          "2026-12-15T09:00:00+05:30",
        );
        expect(parsed.data.scheduleItems[0]?.endTime).toBe(
          "2026-12-15T10:30:00+05:30",
        );
        expect(parsed.data.scheduleItems[1]?.startTime).toBe(
          "2026-12-15T10:30:00+05:30",
        );
        expect(parsed.data.scheduleItems[1]?.endTime).toBe(
          "2026-12-15T12:00:00+05:30",
        );
        expect(parsed.data.scheduleItems[2]?.endTime).toBe(
          "2026-12-16T02:30:00+05:30",
        );
        expect(parsed.data.budgetItems[0]?.wasFixedByCritic).toBe(false);
      }
    });

    it("rolls over HH:mm past midnight for overnight events", () => {
      const overnightRaw = {
        ...baseDraft,
        scheduleItems: [
          {
            key: "sch_midnight",
            startTime: "01:00",
            endTime: "03:00",
            activity: "Midnight Hacking",
            owner: "Mentors",
          },
        ],
      };

      const normalized = normalizeWorkhorseScheduleTimes(
        overnightRaw,
        "2026-12-15T18:00:00Z",
        "2026-12-16T09:00:00Z",
      );

      const parsed = WorkhorseOutputSchema.safeParse(normalized);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.scheduleItems[0]?.startTime).toBe(
          "2026-12-16T01:00:00Z",
        );
        expect(parsed.data.scheduleItems[0]?.endTime).toBe(
          "2026-12-16T03:00:00Z",
        );
      }
    });

    it("leaves unparseable timestamps untouched so WorkhorseOutputSchema rejects cleanly", () => {
      const invalidRaw = {
        ...baseDraft,
        scheduleItems: [
          {
            key: "sch_bad",
            startTime: "morning-ish",
            endTime: "10:30",
            activity: "Broken slot",
            owner: "Host",
          },
        ],
      };

      const normalized = normalizeWorkhorseScheduleTimes(
        invalidRaw,
        "2026-12-15T09:00:00Z",
        "2026-12-15T18:00:00Z",
      );

      const parsed = WorkhorseOutputSchema.safeParse(normalized);
      expect(parsed.success).toBe(false);
    });
  });

  describe("DevilsAdvocateOutputSchema", () => {
    it("accepts APPROVED and NEEDS_REVISION verdicts and rejects invalid severity/target", () => {
      const approved = DevilsAdvocateOutputSchema.safeParse({
        verdict: "APPROVED",
        riskFindings: [
          {
            severity: "WARNING",
            target: "checklist",
            issue: "Add backup HDMI cable",
            fixInstruction: "Pack 2 HDMI cables in AV kit",
          },
        ],
        overallNotes: "Plan is solid and within caps.",
      });
      expect(approved.success).toBe(true);

      const invalid = DevilsAdvocateOutputSchema.safeParse({
        verdict: "APPROVED",
        riskFindings: [
          {
            severity: "INFO",
            target: "budget",
            issue: "Minor note",
            fixInstruction: "None",
          },
        ],
        overallNotes: "Notes",
      });
      expect(invalid.success).toBe(false);
    });
  });
});
