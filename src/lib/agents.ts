import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { getDb, type Database } from "@/db";
import {
  budgetItems,
  checklistItems,
  events,
  scheduleItems,
  venues,
} from "@/db/schema";
import { getSessionUser, type SessionUser } from "@/lib/auth-session";
import {
  collectRepairDiffs,
  enforceDeterministicRepairs,
  runDeterministicGuardrails,
  type GuardrailReport,
  type GuardrailVenueEvent,
} from "@/lib/guardrails";
import {
  callStructuredLLM,
  type GeminiLikeClient,
  type GroqLikeClient,
  type StructuredLLMResult,
} from "@/lib/llm";
import {
  DevilsAdvocateOutputSchema,
  MastermindOutputSchema,
  normalizeWorkhorseScheduleTimes,
  PlanRequestSchema,
  WorkhorseOutputSchema,
  type AgentAuditLog,
  type AgentAuditStep,
  type CriticFinding,
  type DevilsAdvocateOutput,
  type EventType,
  type GuardrailViolation,
  type SSEEvent,
  type WorkhorseOutput,
} from "@/lib/schemas";

export const MAX_AGENT_ITERATIONS = 2 as const;

export const MASTERMIND_SYSTEM_PROMPT = `You are Mastermind, the Lead Event Strategist for Organise.
Analyze the organizer's prompt, venue capacity and amenities, existing venue bookings, budget cap (in INR), and event window.
Return strict JSON matching the MastermindOutput schema:
- summary: concise strategic execution overview
- budgetCaps: array of { category, maxAmount } where sum(maxAmount) <= totalBudget
- recommendedModuleKeys: array of public microsite section types suited to the eventType (e.g., prize_pool, tracks for hackathons; dress_code, menu for parties; prerequisites, learning_outcomes, speaker_bio for workshops)
- executionSubtasks: concrete operational workstreams
- riskHypotheses: key logistical risks to watch out for`;

export const WORKHORSE_SYSTEM_PROMPT = `You are Workhorse, the Precision Event Operations Planner for Organise.
Convert Mastermind's strategy (and any revision findings on Iteration 2) into an executable plan in strict JSON matching WorkhorseOutputSchema.
Hard rules:
1. Every scheduleItems[].startTime and endTime MUST be a valid ISO 8601 datetime with timezone offset (e.g., "2026-12-15T09:00:00Z" or "+05:30") strictly within [eventStart, eventEnd], with startTime < endTime and ZERO overlapping intervals. Align all session start and end times to clean 15-minute boundaries (:00, :15, :30, :45) whenever possible, and include setup and cleanup/teardown buffers.
2. Every budgetItems[].plannedAmount MUST be a non-negative integer in INR, and sum(plannedAmount) MUST be <= totalBudget. Include a contingency reserve when totalBudget > 0.
3. On revision iterations, fix all flagged guardrail violations and critic findings, and set wasFixedByCritic: true on every modified or newly added schedule/budget item.
4. Populate publicModules with attendee-facing content only (never include internal budget figures).`;

export const CRITIC_SYSTEM_PROMPT = `You are Devil's Advocate, the Senior Event Risk Auditor for Organise.
Audit the Workhorse draft against the organizer's prompt, venue capacity, budget cap, and deterministic guardrail report.
Return strict JSON matching DevilsAdvocateOutputSchema:
- verdict: "APPROVED" if the plan is realistic, includes setup/cleanup buffers, has sensible per-head catering/AV/contingency allocations, and has zero critical flaws; otherwise "NEEDS_REVISION".
- riskFindings: array of { severity: "CRITICAL" | "WARNING", target: "schedule" | "budget" | "checklist" | "capacity" | "general", targetKey?, issue, fixInstruction }.
- overallNotes: concise audit summary.`;

export interface ThreeAgentVenueInfo {
  id: number;
  name: string;
  address: string;
  capacity: number;
  amenities: string[];
}

export interface ThreeAgentInput {
  prompt: string;
  title?: string;
  eventType: EventType;
  startTime: Date;
  endTime: Date;
  totalBudget: number;
  seatLimit: number;
  requireApproval: boolean;
  venue: ThreeAgentVenueInfo;
  existingVenueEvents: GuardrailVenueEvent[];
}

export interface ThreeAgentDeps {
  groqClient?: GroqLikeClient;
  geminiClient?: GeminiLikeClient;
  timeoutMs?: number;
  callLLM?: typeof callStructuredLLM;
  onEvent?: (event: SSEEvent) => void | Promise<void>;
}

export interface ThreeAgentResult {
  plan: WorkhorseOutput;
  auditLog: AgentAuditLog;
}

export class PreFlightValidationError extends Error {
  readonly code: "CAPACITY_EXCEEDED" | "VENUE_COLLISION" | "INVALID_TIME_RANGE";
  readonly httpStatus: 400 | 409;

  constructor(
    code: "CAPACITY_EXCEEDED" | "VENUE_COLLISION" | "INVALID_TIME_RANGE",
    httpStatus: 400 | 409,
    message: string,
  ) {
    super(message);
    this.name = "PreFlightValidationError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

async function emitEvent(
  onEvent: ThreeAgentDeps["onEvent"],
  event: SSEEvent,
): Promise<void> {
  if (onEvent) {
    await onEvent(event);
  }
}

import {
  generateDeterministicCritic,
  generateDeterministicMastermind,
  generateDeterministicWorkhorse,
  markRevisedItems,
  patchDeterministicWorkhorse,
} from "@/lib/agents-deterministic";


export async function runThreeAgentPlan(
  input: ThreeAgentInput,
  deps: ThreeAgentDeps = {},
): Promise<ThreeAgentResult> {
  const invokeLLM = deps.callLLM ?? callStructuredLLM;

  // 0. Pre-flight Capacity & Venue Collision Check (zero LLM tokens wasted on impossible constraints)
  const preFlightReport = runDeterministicGuardrails({
    totalBudget: input.totalBudget,
    seatLimit: input.seatLimit,
    venueCapacity: input.venue.capacity,
    venueName: input.venue.name,
    eventStart: input.startTime,
    eventEnd: input.endTime,
    existingVenueEvents: input.existingVenueEvents,
    scheduleItems: [],
    budgetItems: [],
  });

  const preFlightFailure = preFlightReport.violations.find(
    (v) =>
      v.code === "CAPACITY_EXCEEDED" ||
      v.code === "VENUE_COLLISION" ||
      v.code === "INVALID_TIME_RANGE",
  );

  if (preFlightFailure) {
    const code = preFlightFailure.code as
      | "CAPACITY_EXCEEDED"
      | "VENUE_COLLISION"
      | "INVALID_TIME_RANGE";
    const httpStatus = code === "VENUE_COLLISION" ? 409 : 400;
    await emitEvent(deps.onEvent, {
      type: "error",
      code,
      message: preFlightFailure.message,
    });
    throw new PreFlightValidationError(code, httpStatus, preFlightFailure.message);
  }

  const steps: AgentAuditStep[] = [];
  let guardrailViolationsBeforeFix: GuardrailViolation[] = [];
  let finalViolations: GuardrailViolation[] = [];
  let lastCriticFindings: CriticFinding[] = [];

  // 1. Step 1 — Mastermind (Groq)
  await emitEvent(deps.onEvent, {
    type: "stage",
    agent: "mastermind",
    iteration: 1,
    status: "running",
    message: `Mastermind is analyzing ${input.venue.name} capacity, INR ${input.totalBudget.toLocaleString("en-IN")} cap, and strategy...`,
  });

  const mastermindUserPrompt = JSON.stringify({
    prompt: input.prompt,
    title: input.title ?? null,
    eventType: input.eventType,
    eventWindow: {
      startTime: input.startTime.toISOString(),
      endTime: input.endTime.toISOString(),
    },
    totalBudgetInr: input.totalBudget,
    seatLimit: input.seatLimit,
    requireApproval: input.requireApproval,
    venue: input.venue,
    existingVenueBookingsCount: input.existingVenueEvents.length,
  });

  const mastermindRes = await invokeLLM({
    role: "mastermind",
    preferProvider: "groq",
    systemPrompt: MASTERMIND_SYSTEM_PROMPT,
    userPrompt: mastermindUserPrompt,
    schema: MastermindOutputSchema,
    timeoutMs: deps.timeoutMs,
    groqClient: deps.groqClient,
    geminiClient: deps.geminiClient,
    deterministicGenerator: () => generateDeterministicMastermind(input),
  });

  steps.push({
    agent: "mastermind",
    iteration: 1,
    provider: mastermindRes.provider,
    model: mastermindRes.model,
    fallbackUsed: mastermindRes.fallbackUsed,
    fallbackReason: mastermindRes.fallbackReason,
    durationMs: mastermindRes.durationMs,
    status: mastermindRes.fallbackUsed ? "warning" : "done",
    summary: mastermindRes.data.summary,
  });

  await emitEvent(deps.onEvent, {
    type: "stage",
    agent: "mastermind",
    iteration: 1,
    status: mastermindRes.fallbackUsed ? "warning" : "done",
    provider: mastermindRes.provider,
    model: mastermindRes.model,
    fallbackUsed: mastermindRes.fallbackUsed,
    message: mastermindRes.fallbackUsed
      ? `Mastermind completed via ${mastermindRes.provider} fallback (${mastermindRes.model}).`
      : `Mastermind strategy ready via ${mastermindRes.provider} (${mastermindRes.model}).`,
    payload: {
      summary: mastermindRes.data.summary,
      recommendedModuleKeys: mastermindRes.data.recommendedModuleKeys,
    },
  });

  // 2. Iteration Loop (1..MAX_AGENT_ITERATIONS)
  let currentDraft: WorkhorseOutput | null = null;
  let lastGuardrailReport: GuardrailReport | null = null;
  let lastCritic: DevilsAdvocateOutput | null = null;
  let iterationsRun: 1 | 2 = 1;

  for (let iteration = 1 as 1 | 2; iteration <= MAX_AGENT_ITERATIONS; iteration = (iteration + 1) as 1 | 2) {
    iterationsRun = iteration;

    // Step 2 — Workhorse (Gemini)
    await emitEvent(deps.onEvent, {
      type: "stage",
      agent: "workhorse",
      iteration,
      status: "running",
      message:
        iteration === 1
          ? "Workhorse is drafting the schedule, itemized INR budget, checklist, and dynamic microsite..."
          : "Workhorse is patching flagged budget, schedule, and critic items (Iteration 2)...",
    });

    const capturedPrevDraft: WorkhorseOutput | null = currentDraft;
    const capturedPrevReport: GuardrailReport | null = lastGuardrailReport;
    const capturedPrevCritic: DevilsAdvocateOutput | null = lastCritic;

    const workhorsePromptPayload: Record<string, unknown> =
      iteration === 1 || !capturedPrevDraft
        ? {
            mode: "INITIAL_DRAFT",
            request: {
              prompt: input.prompt,
              title: input.title ?? null,
              eventType: input.eventType,
              eventStart: input.startTime.toISOString(),
              eventEnd: input.endTime.toISOString(),
              totalBudgetInr: input.totalBudget,
              seatLimit: input.seatLimit,
              requireApproval: input.requireApproval,
              venue: input.venue,
            },
            mastermindStrategy: mastermindRes.data,
          }
        : {
            mode: "REVISION_PATCH",
            eventStart: input.startTime.toISOString(),
            eventEnd: input.endTime.toISOString(),
            totalBudgetInr: input.totalBudget,
            seatLimit: input.seatLimit,
            previousDraft: capturedPrevDraft,
            guardrailViolations: capturedPrevReport?.violations ?? [],
            criticFindings: capturedPrevCritic?.riskFindings ?? [],
          };

    const workhorseRes: StructuredLLMResult<WorkhorseOutput> =
      await invokeLLM<WorkhorseOutput>({
        role: "workhorse",
        preferProvider: "gemini",
        systemPrompt: WORKHORSE_SYSTEM_PROMPT,
        userPrompt: JSON.stringify(workhorsePromptPayload),
        schema: WorkhorseOutputSchema,
        timeoutMs: deps.timeoutMs,
        groqClient: deps.groqClient,
        geminiClient: deps.geminiClient,
        preTransformRaw: (raw) =>
          normalizeWorkhorseScheduleTimes(raw, input.startTime, input.endTime),
        deterministicGenerator: (): WorkhorseOutput =>
          iteration === 2 &&
          capturedPrevDraft &&
          capturedPrevReport &&
          capturedPrevCritic
            ? patchDeterministicWorkhorse(
                capturedPrevDraft,
                capturedPrevReport,
                capturedPrevCritic,
                input,
              )
            : generateDeterministicWorkhorse(input),
      });

    const activeDraft: WorkhorseOutput =
      iteration === 2 && capturedPrevDraft
        ? markRevisedItems(
            capturedPrevDraft,
            workhorseRes.data,
            capturedPrevReport?.violations ?? [],
            capturedPrevCritic?.riskFindings ?? [],
          )
        : workhorseRes.data;
    currentDraft = activeDraft;

    steps.push({
      agent: "workhorse",
      iteration,
      provider: workhorseRes.provider,
      model: workhorseRes.model,
      fallbackUsed: workhorseRes.fallbackUsed,
      fallbackReason: workhorseRes.fallbackReason,
      durationMs: workhorseRes.durationMs,
      status: workhorseRes.fallbackUsed ? "warning" : "done",
      summary: `${iteration === 1 ? "Drafted" : "Patched"} ${activeDraft.scheduleItems.length} schedule blocks, ${activeDraft.budgetItems.length} budget items, and ${activeDraft.checklistItems.length} checklist tasks.`,
    });

    await emitEvent(deps.onEvent, {
      type: "stage",
      agent: "workhorse",
      iteration,
      status: workhorseRes.fallbackUsed ? "warning" : "done",
      provider: workhorseRes.provider,
      model: workhorseRes.model,
      fallbackUsed: workhorseRes.fallbackUsed,
      message: workhorseRes.fallbackUsed
        ? `Workhorse ${iteration === 2 ? "revisions " : ""}completed via ${workhorseRes.provider} fallback (${workhorseRes.model}).`
        : `Workhorse ${iteration === 2 ? "revisions " : ""}completed via ${workhorseRes.provider} (${workhorseRes.model}).`,
      payload: {
        eventTitle: activeDraft.eventTitle,
        scheduleCount: activeDraft.scheduleItems.length,
        budgetCount: activeDraft.budgetItems.length,
        checklistCount: activeDraft.checklistItems.length,
      },
    });

    // Step 3a — Deterministic TS Guardrails
    const guardStart = Date.now();
    await emitEvent(deps.onEvent, {
      type: "stage",
      agent: "guardrails",
      iteration,
      status: "running",
      provider: "typescript",
      model: "deterministic-ts",
      message:
        "Running deterministic TypeScript guardrails (budget cap, schedule bounds/overlaps, venue capacity)...",
    });

    const report = runDeterministicGuardrails({
      totalBudget: input.totalBudget,
      seatLimit: input.seatLimit,
      venueCapacity: input.venue.capacity,
      venueName: input.venue.name,
      eventStart: input.startTime,
      eventEnd: input.endTime,
      existingVenueEvents: input.existingVenueEvents,
      scheduleItems: activeDraft.scheduleItems,
      budgetItems: activeDraft.budgetItems,
    });
    lastGuardrailReport = report;

    if (iteration === 1) {
      guardrailViolationsBeforeFix = report.violations;
    }
    finalViolations = report.violations;

    steps.push({
      agent: "guardrails",
      iteration,
      provider: "typescript",
      model: "deterministic-ts",
      fallbackUsed: false,
      durationMs: Math.max(1, Date.now() - guardStart),
      status: report.passed ? "done" : "warning",
      summary: report.passed
        ? `All deterministic guardrails passed (planned ₹${report.plannedTotal.toLocaleString("en-IN")} / ₹${input.totalBudget.toLocaleString("en-IN")}).`
        : `Detected ${report.violations.length} deterministic violation(s): ${report.violations.map((v) => v.code).join(", ")}.`,
    });

    await emitEvent(deps.onEvent, {
      type: "stage",
      agent: "guardrails",
      iteration,
      status: report.passed ? "done" : "warning",
      provider: "typescript",
      model: "deterministic-ts",
      fallbackUsed: false,
      message: report.passed
        ? `Deterministic guardrails passed (₹${report.plannedTotal.toLocaleString("en-IN")} / ₹${input.totalBudget.toLocaleString("en-IN")}).`
        : `Guardrails caught ${report.violations.length} violation(s): ${report.violations.map((v) => v.code).join(", ")}.`,
      payload: {
        passed: report.passed,
        plannedTotal: report.plannedTotal,
        remainingBudget: report.remainingBudget,
        violations: report.violations,
      },
    });

    // Step 3b — Devil's Advocate Critic (Groq 120B)
    await emitEvent(deps.onEvent, {
      type: "stage",
      agent: "critic",
      iteration,
      status: "running",
      message:
        "Devil's Advocate is auditing buffers, catering/AV realism, and contingency coverage...",
    });

    const criticRes: StructuredLLMResult<DevilsAdvocateOutput> =
      await invokeLLM<DevilsAdvocateOutput>({
        role: "critic",
        preferProvider: "groq",
        systemPrompt: CRITIC_SYSTEM_PROMPT,
        userPrompt: JSON.stringify({
          iteration,
          request: {
            prompt: input.prompt,
            eventType: input.eventType,
            totalBudgetInr: input.totalBudget,
            seatLimit: input.seatLimit,
            venue: input.venue,
            eventStart: input.startTime.toISOString(),
            eventEnd: input.endTime.toISOString(),
          },
          guardrailReport: report,
          workhorseDraft: activeDraft,
        }),
        schema: DevilsAdvocateOutputSchema,
        timeoutMs: deps.timeoutMs,
        groqClient: deps.groqClient,
        geminiClient: deps.geminiClient,
        deterministicGenerator: (): DevilsAdvocateOutput =>
          generateDeterministicCritic(activeDraft, report, input, iteration),
      });

    lastCritic = criticRes.data;
    lastCriticFindings = criticRes.data.riskFindings;

    const hasCriticalFinding = criticRes.data.riskFindings.some(
      (f: CriticFinding) => f.severity === "CRITICAL",
    );
    const needsRevision =
      !report.passed ||
      criticRes.data.verdict === "NEEDS_REVISION" ||
      hasCriticalFinding;

    steps.push({
      agent: "critic",
      iteration,
      provider: criticRes.provider,
      model: criticRes.model,
      fallbackUsed: criticRes.fallbackUsed,
      fallbackReason: criticRes.fallbackReason,
      durationMs: criticRes.durationMs,
      status: needsRevision || criticRes.fallbackUsed ? "warning" : "done",
      summary: criticRes.data.overallNotes,
    });

    if (!needsRevision) {
      await emitEvent(deps.onEvent, {
        type: "stage",
        agent: "critic",
        iteration,
        status: criticRes.fallbackUsed ? "warning" : "done",
        provider: criticRes.provider,
        model: criticRes.model,
        fallbackUsed: criticRes.fallbackUsed,
        message: `Devil's Advocate approved the plan (${criticRes.data.riskFindings.length} advisory note(s)).`,
        payload: criticRes.data,
      });
      break;
    }

    if (iteration < MAX_AGENT_ITERATIONS) {
      await emitEvent(deps.onEvent, {
        type: "stage",
        agent: "critic",
        iteration,
        status: "warning",
        provider: criticRes.provider,
        model: criticRes.model,
        fallbackUsed: criticRes.fallbackUsed,
        message:
          "Revision requested — routing guardrail & critic findings back to Workhorse for Iteration 2...",
        payload: {
          revisionRequested: true,
          verdict: criticRes.data.verdict,
          riskFindings: criticRes.data.riskFindings,
          guardrailViolations: report.violations,
        },
      });
      continue;
    }

    // Iteration 2 final safety net: if deterministic guardrails STILL failed, repair deterministically
    if (!report.passed) {
      const repairedDraft = enforceDeterministicRepairs(activeDraft, report, {
        totalBudget: input.totalBudget,
        eventStart: input.startTime,
        eventEnd: input.endTime,
      });
      const repairDiffs = collectRepairDiffs(activeDraft, repairedDraft);
      currentDraft = repairedDraft;

      const repairedReport = runDeterministicGuardrails({
        totalBudget: input.totalBudget,
        seatLimit: input.seatLimit,
        venueCapacity: input.venue.capacity,
        venueName: input.venue.name,
        eventStart: input.startTime,
        eventEnd: input.endTime,
        existingVenueEvents: input.existingVenueEvents,
        scheduleItems: repairedDraft.scheduleItems,
        budgetItems: repairedDraft.budgetItems,
      });
      finalViolations = repairedReport.violations;

      if (repairDiffs.length > 0) {
        steps.push({
          agent: "guardrails",
          iteration,
          provider: "typescript",
          model: "deterministic-ts",
          fallbackUsed: false,
          durationMs: 0,
          status: repairedReport.passed ? "done" : "warning",
          summary: `Auto-repaired ${repairDiffs.length} item(s): ${repairDiffs.slice(0, 3).join("; ")}`,
        });
      }

      await emitEvent(deps.onEvent, {
        type: "stage",
        agent: "guardrails",
        iteration,
        status: repairedReport.passed ? "done" : "warning",
        provider: "typescript",
        model: "deterministic-ts",
        fallbackUsed: false,
        message:
          "Applied final deterministic safety-net repairs after Iteration 2 to guarantee zero math/schedule violations.",
        payload: {
          repaired: true,
          passed: repairedReport.passed,
          repairs: repairDiffs,
          violations: repairedReport.violations,
        },
      });
    } else {
      await emitEvent(deps.onEvent, {
        type: "stage",
        agent: "critic",
        iteration,
        status: "warning",
        provider: criticRes.provider,
        model: criticRes.model,
        fallbackUsed: criticRes.fallbackUsed,
        message: `Iteration 2 completed (${criticRes.data.riskFindings.length} finding(s)); all deterministic guardrails passed.`,
        payload: criticRes.data,
      });
    }
  }

  if (!currentDraft) {
    throw new Error("Orchestration failed to produce a Workhorse plan.");
  }

  const fixedItemCount =
    currentDraft.scheduleItems.filter((s) => s.wasFixedByCritic).length +
    currentDraft.budgetItems.filter((b) => b.wasFixedByCritic).length;

  const auditLog: AgentAuditLog = {
    iterationsRun,
    maxIterations: MAX_AGENT_ITERATIONS,
    steps,
    guardrailViolationsBeforeFix,
    guardrailViolationsFinal: finalViolations,
    criticFindings: lastCriticFindings,
    fixedItemCount,
  };

  return {
    plan: currentDraft,
    auditLog,
  };
}

export type PlanVenueRecord = ThreeAgentVenueInfo;
export type PlanCollisionEvent = GuardrailVenueEvent;
export type PlanRouteDbAdapter = Database;

export interface PersistPlannedEventInput {
  userId: number;
  venueId: number;
  slug: string;
  title: string;
  eventType: EventType;
  startTime: Date;
  endTime: Date;
  totalBudget: number;
  seatLimit: number;
  requireApproval: boolean;
  plan: WorkhorseOutput;
  auditLog: AgentAuditLog;
}

export type PersistPlanInput = PersistPlannedEventInput;

export interface PlanRouteDeps {
  db?: Database;
  getSessionUser?: () => Promise<SessionUser | null>;
  findVenueByIdForUser?: (
    venueId: number,
    userId: number,
  ) => Promise<ThreeAgentVenueInfo | null>;
  findVenueEventsForUser?: (
    venueId: number,
    userId: number,
  ) => Promise<GuardrailVenueEvent[]>;
  runAgents?: typeof runThreeAgentPlan;
  persistPlannedEvent?: (
    input: PersistPlannedEventInput,
  ) => Promise<{ eventId: number; slug: string }>;
  agentDeps?: Omit<ThreeAgentDeps, "onEvent">;
}

function buildEventSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = nanoid(6).toLowerCase();
  return base ? `${base}-${suffix}` : `event-${suffix}`;
}

export async function handlePlanPost(
  request: Request,
  deps: PlanRouteDeps = {},
): Promise<Response> {
  // 1. Authenticate session
  const resolveSession = deps.getSessionUser ?? getSessionUser;
  const sessionUser = await resolveSession();
  if (!sessionUser) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 },
    );
  }

  // 2. Parse & validate request body
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body" },
      { status: 400 },
    );
  }

  const parsed = PlanRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid event plan request",
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const eventStart = new Date(input.startTime);
  const eventEnd = new Date(input.endTime);

  const resolveDb = () => deps.db ?? getDb();

  // 3. Fetch selected venue strictly scoped to authenticated user
  const findVenue =
    deps.findVenueByIdForUser ??
    (async (venueId: number, userId: number) => {
      const db = resolveDb();
      const rows = await db
        .select({
          id: venues.id,
          name: venues.name,
          address: venues.address,
          capacity: venues.capacity,
          amenities: venues.amenities,
        })
        .from(venues)
        .where(and(eq(venues.id, venueId), eq(venues.userId, userId)))
        .limit(1);
      return rows[0] ?? null;
    });

  const venue = await findVenue(input.venueId, sessionUser.userId);
  if (!venue) {
    return NextResponse.json(
      { error: "Selected venue not found" },
      { status: 404 },
    );
  }

  // 4. Fetch organizer's existing events at this venue
  const findVenueEvents =
    deps.findVenueEventsForUser ??
    (async (venueId: number, userId: number) => {
      const db = resolveDb();
      return db
        .select({
          id: events.id,
          title: events.title,
          startTime: events.startTime,
          endTime: events.endTime,
        })
        .from(events)
        .where(and(eq(events.venueId, venueId), eq(events.userId, userId)));
    });

  const existingVenueEvents = await findVenueEvents(
    venue.id,
    sessionUser.userId,
  );

  // 5. Pre-flight capacity & venue collision checks BEFORE opening SSE stream
  const preFlight = runDeterministicGuardrails({
    totalBudget: input.totalBudget,
    seatLimit: input.seatLimit,
    venueCapacity: venue.capacity,
    venueName: venue.name,
    eventStart,
    eventEnd,
    existingVenueEvents,
    scheduleItems: [],
    budgetItems: [],
  });

  const collisionViolation = preFlight.violations.find(
    (v) => v.code === "VENUE_COLLISION",
  );
  if (collisionViolation) {
    return NextResponse.json(
      {
        error: collisionViolation.message,
        code: collisionViolation.code,
      },
      { status: 409 },
    );
  }

  const capacityOrRangeViolation = preFlight.violations.find(
    (v) => v.code === "CAPACITY_EXCEEDED" || v.code === "INVALID_TIME_RANGE",
  );
  if (capacityOrRangeViolation) {
    return NextResponse.json(
      {
        error: capacityOrRangeViolation.message,
        code: capacityOrRangeViolation.code,
      },
      { status: 400 },
    );
  }

  // 6. Persist helper (uses compensating delete on child insert failure)
  const persistEvent =
    deps.persistPlannedEvent ??
    (async (payload: PersistPlannedEventInput) => {
      const db = resolveDb();
      const [insertedEvent] = await db
        .insert(events)
        .values({
          userId: payload.userId,
          venueId: payload.venueId,
          slug: payload.slug,
          title: payload.title,
          eventType: payload.eventType,
          startTime: payload.startTime,
          endTime: payload.endTime,
          totalBudget: payload.totalBudget,
          seatLimit: payload.seatLimit,
          requireApproval: payload.requireApproval,
          publicModules: payload.plan.publicModules,
          agentAuditLog: payload.auditLog,
        })
        .returning({ id: events.id, slug: events.slug });

      if (!insertedEvent) {
        throw new Error("Failed to insert event record");
      }

      try {
        const batchQueries = [];

        if (payload.plan.scheduleItems.length > 0) {
          batchQueries.push(
            db.insert(scheduleItems).values(
              payload.plan.scheduleItems.map((item) => ({
                eventId: insertedEvent.id,
                startTime: new Date(item.startTime),
                endTime: new Date(item.endTime),
                activity: item.activity,
                owner: item.owner,
                wasFixedByCritic: item.wasFixedByCritic,
              })),
            ),
          );
        }

        if (payload.plan.budgetItems.length > 0) {
          batchQueries.push(
            db.insert(budgetItems).values(
              payload.plan.budgetItems.map((item) => ({
                eventId: insertedEvent.id,
                category: item.category,
                itemName: item.itemName,
                plannedAmount: item.plannedAmount,
                actualSpent: 0,
                wasFixedByCritic: item.wasFixedByCritic,
              })),
            ),
          );
        }

        if (payload.plan.checklistItems.length > 0) {
          batchQueries.push(
            db.insert(checklistItems).values(
              payload.plan.checklistItems.map((item) => ({
                eventId: insertedEvent.id,
                task: item.task,
                timelineGroup: item.timelineGroup,
                isCompleted: false,
              })),
            ),
          );
        }

        if (batchQueries.length > 0) {
          if (typeof (db as { batch?: (q: unknown[]) => Promise<unknown> }).batch === "function") {
            await (db as unknown as { batch: (q: unknown[]) => Promise<unknown> }).batch(batchQueries);
          } else {
            for (const q of batchQueries) {
              await q;
            }
          }
        }
      } catch (childErr) {
        await db.delete(events).where(eq(events.id, insertedEvent.id));
        throw childErr;
      }

      return {
        eventId: insertedEvent.id,
        slug: insertedEvent.slug,
      };
    });

  const executeAgents = deps.runAgents ?? runThreeAgentPlan;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let errorEmitted = false;

      const sendEvent = (event: SSEEvent) => {
        if (closed) return;
        if (event.type === "error") {
          errorEmitted = true;
        }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      try {
        const result = await executeAgents(
          {
            prompt: input.prompt,
            title: input.title,
            eventType: input.eventType,
            startTime: eventStart,
            endTime: eventEnd,
            totalBudget: input.totalBudget,
            seatLimit: input.seatLimit,
            requireApproval: input.requireApproval,
            venue,
            existingVenueEvents,
          },
          {
            ...deps.agentDeps,
            onEvent: sendEvent,
          },
        );

        sendEvent({
          type: "stage",
          agent: "persisting",
          iteration: result.auditLog.iterationsRun,
          status: "running",
          message: "Verifying venue slot and persisting event plan...",
        });

        // Re-check venue collisions right before persistence to close TOCTOU window
        const latestVenueEvents = await findVenueEvents(
          venue.id,
          sessionUser.userId,
        );
        const toctouCheck = runDeterministicGuardrails({
          totalBudget: input.totalBudget,
          seatLimit: input.seatLimit,
          venueCapacity: venue.capacity,
          venueName: venue.name,
          eventStart,
          eventEnd,
          existingVenueEvents: latestVenueEvents,
          scheduleItems: result.plan.scheduleItems,
          budgetItems: result.plan.budgetItems,
        });

        const toctouCollision = toctouCheck.violations.find(
          (v) => v.code === "VENUE_COLLISION",
        );
        if (toctouCollision) {
          sendEvent({
            type: "error",
            code: "VENUE_COLLISION",
            message: toctouCollision.message,
          });
          return;
        }

        const resolvedTitle = input.title ?? result.plan.eventTitle;
        const slug = buildEventSlug(resolvedTitle);

        const persisted = await persistEvent({
          userId: sessionUser.userId,
          venueId: venue.id,
          slug,
          title: resolvedTitle,
          eventType: input.eventType,
          startTime: eventStart,
          endTime: eventEnd,
          totalBudget: input.totalBudget,
          seatLimit: input.seatLimit,
          requireApproval: input.requireApproval,
          plan: result.plan,
          auditLog: result.auditLog,
        });

        sendEvent({
          type: "stage",
          agent: "persisting",
          iteration: result.auditLog.iterationsRun,
          status: "done",
          message: "Event plan persisted and microsite ready.",
        });

        sendEvent({
          type: "complete",
          eventId: persisted.eventId,
          slug: persisted.slug,
          auditSummary: result.auditLog,
        });
      } catch (err) {
        if (!errorEmitted) {
          const code =
            err instanceof PreFlightValidationError ? err.code : "PLAN_FAILED";
          const message =
            err instanceof Error ? err.message : "Failed to generate event plan";
          sendEvent({
            type: "error",
            code,
            message,
          });
        }
      } finally {
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
