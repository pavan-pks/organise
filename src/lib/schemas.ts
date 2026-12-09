import { z } from "zod";
import type {
  DbAgentAuditLog,
  DbAgentAuditStep,
  DbCriticFinding,
  DbGuardrailViolation,
  DbPublicModules,
  DbPublicSection,
} from "@/db/schema";

export const EventTypeSchema = z.enum([
  "hackathon",
  "party",
  "workshop",
  "conference",
  "other",
]);
export type EventType = z.infer<typeof EventTypeSchema>;

const IsoDatetimeSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Invalid ISO 8601 datetime string",
  })
  .transform((val) => new Date(val).toISOString());

export const PlanRequestSchema = z
  .object({
    prompt: z.string().trim().min(10).max(2000),
    venueId: z.coerce.number().int().positive(),
    title: z
      .string()
      .trim()
      .min(3)
      .max(120)
      .optional()
      .or(z.literal("").transform(() => undefined)),
    eventType: EventTypeSchema,
    startTime: IsoDatetimeSchema,
    endTime: IsoDatetimeSchema,
    totalBudget: z.coerce.number().int().min(0).max(100_000_000),
    seatLimit: z.coerce.number().int().min(1).max(100_000),
    requireApproval: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    const startMs = Date.parse(data.startTime);
    const endMs = Date.parse(data.endTime);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endTime"],
        message: "endTime must be strictly after startTime",
      });
    }
  });

export type PlanRequest = z.infer<typeof PlanRequestSchema>;

export const MastermindOutputSchema = z.object({
  summary: z.string().min(1),
  budgetCaps: z
    .array(
      z.object({
        category: z.string().min(1),
        maxAmount: z.number().int().nonnegative(),
      }),
    )
    .min(1),
  recommendedModuleKeys: z.array(z.string().min(1)).min(1),
  executionSubtasks: z.array(z.string().min(1)).min(1),
  riskHypotheses: z.array(z.string().min(1)),
});

export type MastermindOutput = z.infer<typeof MastermindOutputSchema>;

export const PublicSectionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("prize_pool"),
    title: z.string().min(1),
    totalPrize: z.string().min(1),
    prizes: z
      .array(
        z.object({
          place: z.string().min(1),
          reward: z.string().min(1),
        }),
      )
      .min(1),
  }),
  z.object({
    type: z.literal("tracks"),
    title: z.string().min(1),
    tracks: z
      .array(
        z.object({
          name: z.string().min(1),
          description: z.string().min(1),
        }),
      )
      .min(1),
  }),
  z.object({
    type: z.literal("dress_code"),
    title: z.string().min(1),
    code: z.string().min(1),
    notes: z.string().min(1),
  }),
  z.object({
    type: z.literal("menu"),
    title: z.string().min(1),
    items: z
      .array(
        z.object({
          course: z.string().min(1),
          details: z.string().min(1),
        }),
      )
      .min(1),
  }),
  z.object({
    type: z.literal("prerequisites"),
    title: z.string().min(1),
    items: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    type: z.literal("learning_outcomes"),
    title: z.string().min(1),
    items: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    type: z.literal("speaker_bio"),
    title: z.string().min(1),
    speakers: z
      .array(
        z.object({
          name: z.string().min(1),
          role: z.string().min(1),
          bio: z.string().min(1),
        }),
      )
      .min(1),
  }),
  z.object({
    type: z.literal("highlights"),
    title: z.string().min(1),
    items: z
      .array(
        z.object({
          label: z.string().min(1),
          value: z.string().min(1),
        }),
      )
      .min(1),
  }),
]);

export type PublicSection = z.infer<typeof PublicSectionSchema>;

export const PublicModulesSchema = z.object({
  tagline: z.string().min(1),
  description: z.string().min(1),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#2563eb"),
  customQuestions: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        placeholder: z.string().optional(),
        required: z.boolean().default(false),
      }),
    )
    .max(5)
    .default([]),
  faq: z
    .array(
      z.object({
        question: z.string().min(1),
        answer: z.string().min(1),
      }),
    )
    .default([]),
  sections: z.array(PublicSectionSchema).default([]),
});

export type PublicModules = z.infer<typeof PublicModulesSchema>;

// Compile-time structural assignability checks against src/db/schema.ts
const _checkPublicSection: DbPublicSection = null as unknown as PublicSection;
const _checkPublicModules: DbPublicModules = null as unknown as PublicModules;
void _checkPublicSection;
void _checkPublicModules;

export const ScheduleItemSchema = z.object({
  key: z.string().min(1),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  activity: z.string().min(1),
  owner: z.string().min(1),
  wasFixedByCritic: z.boolean().default(false),
});
export type ScheduleItemOutput = z.infer<typeof ScheduleItemSchema>;

export const BudgetItemSchema = z.object({
  key: z.string().min(1),
  category: z.string().min(1),
  itemName: z.string().min(1),
  plannedAmount: z.number().int().nonnegative(),
  wasFixedByCritic: z.boolean().default(false),
});
export type BudgetItemOutput = z.infer<typeof BudgetItemSchema>;

export const ChecklistItemSchema = z.object({
  task: z.string().min(1),
  timelineGroup: z.string().min(1),
});
export type ChecklistItemOutput = z.infer<typeof ChecklistItemSchema>;

export const WorkhorseOutputSchema = z.object({
  eventTitle: z.string().min(3),
  scheduleItems: z.array(ScheduleItemSchema).min(1),
  budgetItems: z.array(BudgetItemSchema).min(1),
  checklistItems: z.array(ChecklistItemSchema).min(1),
  publicModules: PublicModulesSchema,
});

export type WorkhorseOutput = z.infer<typeof WorkhorseOutputSchema>;

export const CriticFindingSchema = z.object({
  severity: z.enum(["CRITICAL", "WARNING"]),
  target: z.enum(["schedule", "budget", "checklist", "capacity", "general"]),
  targetKey: z.string().optional(),
  issue: z.string().min(1),
  fixInstruction: z.string().min(1),
});
export type CriticFinding = z.infer<typeof CriticFindingSchema>;

export const DevilsAdvocateOutputSchema = z.object({
  verdict: z.enum(["APPROVED", "NEEDS_REVISION"]),
  riskFindings: z.array(CriticFindingSchema),
  overallNotes: z.string().min(1),
});

export type DevilsAdvocateOutput = z.infer<typeof DevilsAdvocateOutputSchema>;

export const GuardrailViolationSchema = z.object({
  code: z.string().min(1),
  target: z.enum(["budget", "schedule", "capacity", "venue", "general"]),
  targetKey: z.string().optional(),
  message: z.string().min(1),
  delta: z.number().optional(),
});
export type GuardrailViolation = z.infer<typeof GuardrailViolationSchema>;

export const AgentAuditStepSchema = z.object({
  agent: z.enum(["mastermind", "workhorse", "guardrails", "critic"]),
  iteration: z.number().int().min(1).max(2),
  provider: z.string().min(1),
  model: z.string().min(1),
  fallbackUsed: z.boolean(),
  fallbackReason: z.string().optional(),
  durationMs: z.number().int().nonnegative(),
  status: z.enum(["done", "warning", "failed", "skipped"]),
  summary: z.string().min(1),
});
export type AgentAuditStep = z.infer<typeof AgentAuditStepSchema>;

export const AgentAuditLogSchema = z.object({
  iterationsRun: z.number().int().min(1).max(2),
  maxIterations: z.literal(2),
  steps: z.array(AgentAuditStepSchema),
  guardrailViolationsBeforeFix: z.array(GuardrailViolationSchema),
  guardrailViolationsFinal: z.array(GuardrailViolationSchema),
  criticFindings: z.array(CriticFindingSchema),
  fixedItemCount: z.number().int().nonnegative(),
});

export type AgentAuditLog = z.infer<typeof AgentAuditLogSchema>;

// Compile-time structural assignability checks against src/db/schema.ts
const _checkAuditStep: DbAgentAuditStep = null as unknown as AgentAuditStep;
const _checkViolation: DbGuardrailViolation =
  null as unknown as GuardrailViolation;
const _checkFinding: DbCriticFinding = null as unknown as CriticFinding;
const _checkAuditLog: DbAgentAuditLog = null as unknown as AgentAuditLog;
void _checkAuditStep;
void _checkViolation;
void _checkFinding;
void _checkAuditLog;

export type SSEStageAgent =
  | "mastermind"
  | "workhorse"
  | "guardrails"
  | "critic"
  | "persisting";

export type SSEStageEvent = {
  type: "stage";
  agent: SSEStageAgent;
  iteration: number;
  status: "running" | "done" | "warning";
  provider?: string;
  model?: string;
  fallbackUsed?: boolean;
  message: string;
  payload?: unknown;
};

export type SSECompleteEvent = {
  type: "complete";
  eventId: number;
  slug: string;
  auditSummary: AgentAuditLog;
};

export type SSEErrorEvent = {
  type: "error";
  code: string;
  message: string;
};

export type SSEEvent = SSEStageEvent | SSECompleteEvent | SSEErrorEvent;

function extractDateAndOffset(eventStart: Date | string): {
  dateStr: string;
  offset: string;
  startMs: number;
} {
  if (typeof eventStart === "string") {
    const trimmed = eventStart.trim();
    const match = trimmed.match(
      /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/,
    );
    const parsedMs = Date.parse(trimmed);
    if (match && !Number.isNaN(parsedMs)) {
      return {
        dateStr: match[1],
        offset: match[2],
        startMs: parsedMs,
      };
    }
  }

  const dateObj =
    eventStart instanceof Date ? eventStart : new Date(eventStart);
  const ms = dateObj.getTime();
  if (Number.isNaN(ms)) {
    const now = new Date();
    return {
      dateStr: now.toISOString().slice(0, 10),
      offset: "Z",
      startMs: now.getTime(),
    };
  }
  return {
    dateStr: dateObj.toISOString().slice(0, 10),
    offset: "Z",
    startMs: ms,
  };
}

function addCalendarDay(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function normalizeSingleScheduleTimestamp(
  raw: unknown,
  baseDate: string,
  offset: string,
  anchorStartMs: number,
): unknown {
  if (typeof raw !== "string") {
    return raw;
  }
  const value = raw.trim();
  if (value.length === 0) {
    return raw;
  }

  // Already has explicit timezone offset (`Z` or `±HH:MM`)
  const alreadyOffsetMatch = value.match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/,
  );
  if (alreadyOffsetMatch) {
    const [, datePart, hm, sec, frac, tz] = alreadyOffsetMatch;
    const normalized = `${datePart}T${hm}:${sec ?? "00"}${frac ?? ""}${tz}`;
    return !Number.isNaN(Date.parse(normalized)) ? normalized : raw;
  }

  // Time-only "HH:mm" or "HH:mm:ss"
  const timeOnlyMatch = value.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (timeOnlyMatch) {
    const [, hh, mm, ss] = timeOnlyMatch;
    const timePart = `${hh}:${mm}:${ss ?? "00"}`;
    const candidateSameDay = `${baseDate}T${timePart}${offset}`;
    const candidateMs = Date.parse(candidateSameDay);
    if (!Number.isNaN(candidateMs)) {
      // Handle multi-day / overnight events: if time-only resolves before anchorStartMs
      // (eventStart for startTime, or resolved startTime for endTime), wrap to the next
      // calendar day whenever candidateNextDay > anchorStartMs (even if past eventEnd).
      if (candidateMs < anchorStartMs) {
        const nextDate = addCalendarDay(baseDate, 1);
        const candidateNextDay = `${nextDate}T${timePart}${offset}`;
        const nextMs = Date.parse(candidateNextDay);
        if (!Number.isNaN(nextMs) && nextMs > anchorStartMs) {
          return candidateNextDay;
        }
      }
      return candidateSameDay;
    }
    return raw;
  }

  // Timezone-naive ISO datetime: "YYYY-MM-DDTHH:mm" or "YYYY-MM-DD HH:mm:ss(.sss)"
  const naiveIsoMatch = value.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(\.\d+)?)?$/,
  );
  if (naiveIsoMatch) {
    const [, datePart, hm, sec, frac] = naiveIsoMatch;
    const candidate = `${datePart}T${hm}:${sec ?? "00"}${frac ?? ""}${offset}`;
    return !Number.isNaN(Date.parse(candidate)) ? candidate : raw;
  }

  // Leave unparseable strings untouched so WorkhorseOutputSchema rejects cleanly
  return raw;
}

/**
 * Deterministically normalizes `"HH:mm"` and timezone-naive ISO timestamps on a raw
 * Workhorse draft against `eventStart`'s calendar date and timezone offset before
 * running `WorkhorseOutputSchema.safeParse`. Unparseable strings are left untouched
 * so schema validation rejects them cleanly.
 */
export function normalizeWorkhorseScheduleTimes<T>(
  rawDraft: T,
  eventStart: Date | string,
  eventEnd?: Date | string,
): T {
  void eventEnd;
  if (
    rawDraft === null ||
    typeof rawDraft !== "object" ||
    !("scheduleItems" in rawDraft) ||
    !Array.isArray((rawDraft as { scheduleItems: unknown }).scheduleItems)
  ) {
    return rawDraft;
  }

  const { dateStr, offset, startMs } = extractDateAndOffset(eventStart);

  const draftRecord = rawDraft as Record<string, unknown> & {
    scheduleItems: unknown[];
  };

  const normalizedScheduleItems = draftRecord.scheduleItems.map((item) => {
    if (item === null || typeof item !== "object") {
      return item;
    }
    const itemRecord = item as Record<string, unknown>;
    const normalizedStart = normalizeSingleScheduleTimestamp(
      itemRecord.startTime,
      dateStr,
      offset,
      startMs,
    );

    const startParsedMs =
      typeof normalizedStart === "string" ? Date.parse(normalizedStart) : Number.NaN;
    const effectiveEndAnchorMs = !Number.isNaN(startParsedMs)
      ? Math.max(startMs, startParsedMs)
      : startMs;

    const normalizedEnd = normalizeSingleScheduleTimestamp(
      itemRecord.endTime,
      typeof normalizedStart === "string" && /^\d{4}-\d{2}-\d{2}/.test(normalizedStart)
        ? normalizedStart.slice(0, 10)
        : dateStr,
      offset,
      effectiveEndAnchorMs,
    );

    return {
      ...itemRecord,
      startTime: normalizedStart,
      endTime: normalizedEnd,
    };
  });

  return {
    ...draftRecord,
    scheduleItems: normalizedScheduleItems,
  } as T;
}
