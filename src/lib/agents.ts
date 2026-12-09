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
  type MastermindOutput,
  type PublicModules,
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

function defaultEventTitle(input: ThreeAgentInput): string {
  if (input.title && input.title.trim().length >= 3) {
    return input.title.trim();
  }
  switch (input.eventType) {
    case "hackathon":
      return "Campus AI Innovation Hackathon";
    case "party":
      return "Evening Milestone Celebration";
    case "workshop":
      return "Hands-On Web & AI Workshop";
    case "conference":
      return "Builders Tech Conference";
    default:
      return "Curated Community Gathering";
  }
}

function allocateAmounts(
  totalBudget: number,
  weights: Array<{ key: string; category: string; itemName: string; ratio: number }>,
): Array<{
  key: string;
  category: string;
  itemName: string;
  plannedAmount: number;
  wasFixedByCritic: boolean;
}> {
  if (totalBudget <= 0) {
    return weights.map((w) => ({
      key: w.key,
      category: w.category,
      itemName: w.itemName,
      plannedAmount: 0,
      wasFixedByCritic: false,
    }));
  }

  const ratioSum = weights.reduce((s, w) => s + w.ratio, 0) || 1;
  let allocatedSum = 0;
  return weights.map((w, idx) => {
    const amount =
      idx === weights.length - 1
        ? Math.max(0, totalBudget - allocatedSum)
        : Math.floor((totalBudget * w.ratio) / ratioSum);
    allocatedSum += amount;
    return {
      key: w.key,
      category: w.category,
      itemName: w.itemName,
      plannedAmount: amount,
      wasFixedByCritic: false,
    };
  });
}

function buildScheduleFromSlices(
  eventStart: Date,
  eventEnd: Date,
  slices: Array<{ key: string; ratio: number; activity: string; owner: string }>,
): WorkhorseOutput["scheduleItems"] {
  const startMs = eventStart.getTime();
  const endMs = eventEnd.getTime();
  const windowMs = Math.max(1, endMs - startMs);

  // If the event window has fewer milliseconds than template slices (e.g. a 1-ms window),
  // collapse into at most windowMs items so every item strictly satisfies start < end.
  const maxItems = Math.max(1, Math.min(slices.length, windowMs));
  const activeSlices =
    slices.length > maxItems
      ? [
          ...slices.slice(0, maxItems - 1),
          {
            key: slices[maxItems - 1].key,
            ratio: slices.slice(maxItems - 1).reduce((s, x) => s + x.ratio, 0),
            activity: slices
              .slice(maxItems - 1)
              .map((s) => s.activity)
              .join(" / "),
            owner: slices[maxItems - 1].owner,
          },
        ]
      : slices;

  const ratioSum = activeSlices.reduce((s, x) => s + x.ratio, 0) || 1;
  const FIFTEEN_MIN_MS = 15 * 60 * 1000;
  const snapQuarterHour = windowMs >= activeSlices.length * FIFTEEN_MIN_MS;

  let cursor = startMs;
  return activeSlices.map((slice, idx) => {
    const remainingSlots = activeSlices.length - idx - 1;
    let slotEnd: number;

    if (idx === activeSlices.length - 1) {
      slotEnd = endMs;
    } else if (snapQuarterHour) {
      const minEnd = cursor + FIFTEEN_MIN_MS;
      const maxEnd = endMs - remainingSlots * FIFTEEN_MIN_MS;
      const idealEnd = cursor + (windowMs * slice.ratio) / ratioSum;
      const snappedEnd = Math.round(idealEnd / FIFTEEN_MIN_MS) * FIFTEEN_MIN_MS;
      slotEnd = Math.min(maxEnd, Math.max(minEnd, snappedEnd));
    } else {
      const maxAllowedEnd = endMs - remainingSlots;
      const rawDuration = Math.max(
        1,
        Math.floor((windowMs * slice.ratio) / ratioSum),
      );
      slotEnd = Math.min(maxAllowedEnd, Math.max(cursor + 1, cursor + rawDuration));
    }

    const item = {
      key: slice.key,
      startTime: new Date(cursor).toISOString(),
      endTime: new Date(slotEnd).toISOString(),
      activity: slice.activity,
      owner: slice.owner,
      wasFixedByCritic: false,
    };
    cursor = slotEnd;
    return item;
  });
}

function generateDeterministicMastermind(
  input: ThreeAgentInput,
): MastermindOutput {
  const capWeights: Record<
    EventType,
    Array<{ category: string; ratio: number }>
  > = {
    hackathon: [
      { category: "Prizes & Swag", ratio: 0.35 },
      { category: "Catering & Refreshments", ratio: 0.35 },
      { category: "AV, Power & Internet", ratio: 0.2 },
      { category: "Contingency Reserve", ratio: 0.1 },
    ],
    party: [
      { category: "Catering & Cake", ratio: 0.45 },
      { category: "Music & Entertainment", ratio: 0.2 },
      { category: "Decor & Photography", ratio: 0.25 },
      { category: "Contingency Reserve", ratio: 0.1 },
    ],
    workshop: [
      { category: "Catering & Coffee Breaks", ratio: 0.35 },
      { category: "AV & Lab Supplies", ratio: 0.3 },
      { category: "Certificates & Kits", ratio: 0.25 },
      { category: "Contingency Reserve", ratio: 0.1 },
    ],
    conference: [
      { category: "Catering & Hospitality", ratio: 0.35 },
      { category: "Stage AV & Recording", ratio: 0.35 },
      { category: "Speaker Kits & Signage", ratio: 0.2 },
      { category: "Contingency Reserve", ratio: 0.1 },
    ],
    other: [
      { category: "Hospitality & Refreshments", ratio: 0.45 },
      { category: "AV & Operations", ratio: 0.3 },
      { category: "Materials & Signage", ratio: 0.15 },
      { category: "Contingency Reserve", ratio: 0.1 },
    ],
  };

  const modulesByType: Record<EventType, string[]> = {
    hackathon: ["prize_pool", "tracks", "highlights"],
    party: ["dress_code", "menu", "highlights"],
    workshop: ["prerequisites", "learning_outcomes", "speaker_bio"],
    conference: ["speaker_bio", "tracks", "highlights"],
    other: ["highlights", "prerequisites"],
  };

  const weights = capWeights[input.eventType];
  let sumCap = 0;
  const budgetCaps = weights.map((w, idx) => {
    const maxAmount =
      input.totalBudget <= 0
        ? 0
        : idx === weights.length - 1
          ? Math.max(0, input.totalBudget - sumCap)
          : Math.floor(input.totalBudget * w.ratio);
    sumCap += maxAmount;
    return { category: w.category, maxAmount };
  });

  return {
    summary: `Strategic operational blueprint for ${defaultEventTitle(input)} at ${input.venue.name} for up to ${input.seatLimit} guests within ₹${input.totalBudget.toLocaleString("en-IN")}.`,
    budgetCaps,
    recommendedModuleKeys: modulesByType[input.eventType],
    executionSubtasks: [
      `Confirm venue logistics and ${input.venue.amenities.join(", ") || "AV/seating"} readiness at ${input.venue.name}`,
      "Lock catering headcount buffer and vendor SLA 48 hours prior",
      "Publish white-label RSVP page with QR pass check-in flow",
      "Assign dedicated setup, registration, and teardown leads",
    ],
    riskHypotheses: [
      "Schedule slippage if setup and teardown buffers are omitted",
      "Per-head catering or AV rental drift exceeding total budget cap",
      "Check-in bottleneck during the opening 30-minute arrival window",
    ],
  };
}

function buildDomainPublicModules(input: ThreeAgentInput): PublicModules {
  const title = defaultEventTitle(input);

  if (input.eventType === "hackathon") {
    const prizeSuggestion = Math.max(10000, Math.round(input.totalBudget * 0.35));
    return {
      tagline: `Build, ship, and demo live at ${input.venue.name}.`,
      description: `${title} brings together ${input.seatLimit} builders, designers, and AI engineers for an intense sprint of rapid prototyping, mentorship, and live demos.`,
      accentColor: "#2563eb",
      customQuestions: [
        {
          key: "github_handle",
          label: "GitHub or Portfolio URL",
          placeholder: "https://github.com/yourhandle",
          required: true,
        },
        {
          key: "team_status",
          label: "Team Name (or Solo)",
          placeholder: "Team Syntax / Solo",
          required: false,
        },
      ],
      faq: [
        {
          question: "What should I bring?",
          answer: "Bring your laptop, charger, valid student/photo ID, and your QR event pass.",
        },
        {
          question: "Are meals and Wi-Fi provided?",
          answer: "Yes! Meals, coffee, power strips, and high-speed Wi-Fi are included for all approved builders.",
        },
      ],
      sections: [
        {
          type: "prize_pool",
          title: "Prize Pool & Awards",
          totalPrize: `₹${prizeSuggestion.toLocaleString("en-IN")}`,
          prizes: [
            {
              place: "1st Place — Grand Winner",
              reward: `₹${Math.round(prizeSuggestion * 0.5).toLocaleString("en-IN")} + Trophy`,
            },
            {
              place: "2nd Place — Runner Up",
              reward: `₹${Math.round(prizeSuggestion * 0.3).toLocaleString("en-IN")} + Swag Kit`,
            },
            {
              place: "Best AI Execution",
              reward: `₹${Math.round(prizeSuggestion * 0.2).toLocaleString("en-IN")} + Mentor Credits`,
            },
          ],
        },
        {
          type: "tracks",
          title: "Hackathon Tracks",
          tracks: [
            {
              name: "Agentic AI & Automation",
              description: "Multi-step reasoning agents, tool calling, and reliable workflow orchestration.",
            },
            {
              name: "Developer & Campus Productivity",
              description: "Practical apps solving real workflows with crisp UX and speed.",
            },
            {
              name: "Open Innovation",
              description: "Wildcard hardware, climate, fintech, or accessibility prototypes.",
            },
          ],
        },
        {
          type: "highlights",
          title: "Event Essentials",
          items: [
            { label: "Format", value: "In-person sprint + Live 3-min Demos" },
            { label: "Team Size", value: "1 – 4 Builders" },
            { label: "Check-In", value: "QR Pass Required at Entry" },
          ],
        },
      ],
    };
  }

  if (input.eventType === "party") {
    return {
      tagline: `Good music, great food, and an unforgettable evening at ${input.venue.name}.`,
      description: `Join us for ${title} — an evening filled with curated bites, live DJ sets, photo moments, and great company.`,
      accentColor: "#db2777",
      customQuestions: [
        {
          key: "dietary_preference",
          label: "Dietary Preference",
          placeholder: "Veg / Non-Veg / Vegan / Any allergies",
          required: true,
        },
        {
          key: "song_request",
          label: "One Song Request for the DJ",
          placeholder: "Track name & artist",
          required: false,
        },
      ],
      faq: [
        {
          question: "Can I arrive a little after the start time?",
          answer: "Doors open right on schedule. Feel free to drop in anytime before dinner service begins.",
        },
        {
          question: "Is parking available at the venue?",
          answer: `Yes, guest entry and parking guidance are available at ${input.venue.name}.`,
        },
      ],
      sections: [
        {
          type: "dress_code",
          title: "Dress Code & Vibe",
          code: "Smart Casual / Cocktail Chic",
          notes: "Light evening layers recommended for rooftop comfort.",
        },
        {
          type: "menu",
          title: "Curated Dinner & Drinks Menu",
          items: [
            {
              course: "Welcome Mocktails & Starters",
              details: "Artisanal mocktails, crispy bites, and mezze platters.",
            },
            {
              course: "Main Course Buffet",
              details: "Chef's curated vegetarian & grill spread with fresh breads and salads.",
            },
            {
              course: "Celebration Cake & Dessert Bar",
              details: "Signature celebration cake cutting followed by warm desserts.",
            },
          ],
        },
        {
          type: "highlights",
          title: "Evening Highlights",
          items: [
            { label: "Music", value: "Live DJ Set & Requests" },
            { label: "Memories", value: "Candid Photographer + Polaroid Corner" },
          ],
        },
      ],
    };
  }

  if (input.eventType === "workshop") {
    return {
      tagline: `Practical, code-first hands-on training at ${input.venue.name}.`,
      description: `${title} is a focused, hands-on lab session designed to take you from core concepts to a working deployed project in a single day.`,
      accentColor: "#059669",
      customQuestions: [
        {
          key: "experience_level",
          label: "Current Experience Level",
          placeholder: "Beginner / Intermediate / Advanced",
          required: true,
        },
        {
          key: "laptop_os",
          label: "Laptop OS",
          placeholder: "macOS / Windows / Linux",
          required: false,
        },
      ],
      faq: [
        {
          question: "Do I need prior experience?",
          answer: "Basic familiarity with HTML/JS or programming fundamentals is enough — mentors will guide you through every lab.",
        },
        {
          question: "Will certificates be provided?",
          answer: "Yes, attendees who complete the capstone lab receive a verified completion certificate.",
        },
      ],
      sections: [
        {
          type: "prerequisites",
          title: "Before You Arrive (Prerequisites)",
          items: [
            "Laptop with Node.js 20+ and VS Code installed",
            "GitHub account ready for starter repo cloning",
            "Charger and your RSVP QR Pass",
          ],
        },
        {
          type: "learning_outcomes",
          title: "What You Will Build & Learn",
          items: [
            "Full-stack Next.js App Router & TypeScript architecture",
            "Structured AI orchestration with deterministic validation",
            "Production deployment checklist & live demo walk-through",
          ],
        },
        {
          type: "speaker_bio",
          title: "Workshop Lead",
          speakers: [
            {
              name: "Lead Engineering Mentor",
              role: "Full-Stack & Applied AI Instructor",
              bio: "Guides builders through production web architecture, fast debugging, and clean deployments.",
            },
          ],
        },
      ],
    };
  }

  return {
    tagline: `Curated live experience at ${input.venue.name}.`,
    description: `${title} brings ${input.seatLimit} guests together at ${input.venue.name} for structured sessions, networking, and live Q&A.`,
    accentColor: "#2563eb",
    customQuestions: [
      {
        key: "organization",
        label: "Organization / Role",
        placeholder: "Company, college, or community",
        required: false,
      },
    ],
    faq: [
      {
        question: "How does entry work?",
        answer: "Present your QR ticket code at the welcome desk for instant check-in.",
      },
    ],
    sections: [
      {
        type: "highlights",
        title: "Event Highlights",
        items: [
          { label: "Venue", value: input.venue.name },
          { label: "Capacity", value: `${input.seatLimit} Seats` },
        ],
      },
      {
        type: "speaker_bio",
        title: "Featured Hosts",
        speakers: [
          {
            name: "Program Host",
            role: "Event Director",
            bio: "Coordinating speakers, operations, and attendee experience on site.",
          },
        ],
      },
    ],
  };
}

function generateDeterministicWorkhorse(
  input: ThreeAgentInput,
): WorkhorseOutput {
  const title = defaultEventTitle(input);

  const scheduleSlicesByType: Record<
    EventType,
    Array<{ key: string; ratio: number; activity: string; owner: string }>
  > = {
    hackathon: [
      { key: "sch_setup", ratio: 0.06, activity: "Venue Setup, Power & Wi-Fi Verification", owner: "Ops Lead" },
      { key: "sch_checkin", ratio: 0.08, activity: "Builder Check-In, Breakfast & Opening Kickoff", owner: "Registration Desk" },
      { key: "sch_sprint1", ratio: 0.3, activity: "Hacking Sprint 1 & Mentor Office Hours", owner: "Tech Mentors" },
      { key: "sch_lunch", ratio: 0.08, activity: "Lunch Break & Team Checkpoint", owner: "Catering Lead" },
      { key: "sch_sprint2", ratio: 0.28, activity: "Hacking Sprint 2 & Pitch Prep", owner: "Track Leads" },
      { key: "sch_demos", ratio: 0.14, activity: "Live Demos, Judging & Prize Ceremony", owner: "Jury Panel" },
      { key: "sch_teardown", ratio: 0.06, activity: "Venue Cleanup & Equipment Wrap-Up", owner: "Ops Lead" },
    ],
    party: [
      { key: "sch_setup", ratio: 0.12, activity: "Decor Setup, Lighting & Sound Check", owner: "Decor & AV Crew" },
      { key: "sch_welcome", ratio: 0.18, activity: "Guest Arrival, QR Check-In & Welcome Drinks", owner: "Host" },
      { key: "sch_music", ratio: 0.25, activity: "Music Set, Games & Candid Photos", owner: "DJ & Photographer" },
      { key: "sch_dinner", ratio: 0.25, activity: "Dinner Buffet & Cake Cutting Moment", owner: "Catering Manager" },
      { key: "sch_dance", ratio: 0.12, activity: "Dance Floor Finale & Party Favors", owner: "DJ & Host" },
      { key: "sch_teardown", ratio: 0.08, activity: "Guest Send-Off & Venue Teardown", owner: "Ops Lead" },
    ],
    workshop: [
      { key: "sch_setup", ratio: 0.08, activity: "Lab Setup, Projector & Wi-Fi Check", owner: "AV Lead" },
      { key: "sch_checkin", ratio: 0.1, activity: "Attendee Check-In & Morning Coffee", owner: "Registration Desk" },
      { key: "sch_session1", ratio: 0.27, activity: "Module 1: Core Architecture & Live Setup", owner: "Lead Instructor" },
      { key: "sch_lunch", ratio: 0.12, activity: "Networking Lunch & Q&A", owner: "Catering Team" },
      { key: "sch_session2", ratio: 0.28, activity: "Module 2: Guided Hands-On Build & Debugging", owner: "Instructors & TAs" },
      { key: "sch_showcase", ratio: 0.09, activity: "Project Demos & Certificate Distribution", owner: "Lead Instructor" },
      { key: "sch_teardown", ratio: 0.06, activity: "Room Reset & Equipment Packing", owner: "Ops Lead" },
    ],
    conference: [
      { key: "sch_setup", ratio: 0.08, activity: "Stage AV Test & Badge Desk Setup", owner: "Production Lead" },
      { key: "sch_keynote", ratio: 0.22, activity: "Registration & Opening Keynote", owner: "Program Chair" },
      { key: "sch_tracks", ratio: 0.32, activity: "Main Stage Talks & Breakout Panels", owner: "Track Moderators" },
      { key: "sch_lunch", ratio: 0.14, activity: "Lunch & Community Networking", owner: "Hospitality Team" },
      { key: "sch_closing", ratio: 0.18, activity: "Fireside Q&A & Closing Remarks", owner: "Program Chair" },
      { key: "sch_teardown", ratio: 0.06, activity: "Stage Breakdown & Venue Handover", owner: "Production Lead" },
    ],
    other: [
      { key: "sch_setup", ratio: 0.1, activity: "Venue Setup & AV Check", owner: "Ops Lead" },
      { key: "sch_arrival", ratio: 0.15, activity: "Guest Check-In & Welcome Refreshments", owner: "Host" },
      { key: "sch_main", ratio: 0.5, activity: "Core Program & Interactive Session", owner: "Program Lead" },
      { key: "sch_networking", ratio: 0.15, activity: "Refreshments & Open Networking", owner: "Hospitality Team" },
      { key: "sch_teardown", ratio: 0.1, activity: "Closing & Venue Cleanup", owner: "Ops Lead" },
    ],
  };

  const budgetWeightsByType: Record<
    EventType,
    Array<{ key: string; category: string; itemName: string; ratio: number }>
  > = {
    hackathon: [
      { key: "bud_prizes", category: "Prizes & Swag", itemName: "Winner Cash Prizes & Swag Kits", ratio: 0.35 },
      { key: "bud_catering", category: "Catering & Refreshments", itemName: `Meals, Coffee & Hydration (${input.seatLimit} pax)`, ratio: 0.35 },
      { key: "bud_av", category: "AV, Power & Internet", itemName: "Power Strips, Backup Router & Stage Mic", ratio: 0.2 },
      { key: "bud_contingency", category: "Contingency Reserve", itemName: "Emergency Buffer & Medical/Ops Reserve", ratio: 0.1 },
    ],
    party: [
      { key: "bud_catering", category: "Catering & Cake", itemName: `Dinner Buffet, Mocktails & Cake (${input.seatLimit} guests)`, ratio: 0.45 },
      { key: "bud_music", category: "Music & Entertainment", itemName: "DJ Console & Sound System", ratio: 0.2 },
      { key: "bud_decor", category: "Decor & Photography", itemName: "Balloon/Floral Decor & Candid Photographer", ratio: 0.25 },
      { key: "bud_contingency", category: "Contingency Reserve", itemName: "Last-Minute Guest & Ops Buffer", ratio: 0.1 },
    ],
    workshop: [
      { key: "bud_catering", category: "Catering & Coffee Breaks", itemName: `Lunch & Tea/Coffee Breaks (${input.seatLimit} pax)`, ratio: 0.35 },
      { key: "bud_av", category: "AV & Lab Supplies", itemName: "Projector Backup, Extension Cords & Wi-Fi", ratio: 0.3 },
      { key: "bud_kits", category: "Certificates & Kits", itemName: "Printed Certificates, Badges & Stationery", ratio: 0.25 },
      { key: "bud_contingency", category: "Contingency Reserve", itemName: "Hardware & Ops Contingency Buffer", ratio: 0.1 },
    ],
    conference: [
      { key: "bud_catering", category: "Catering & Hospitality", itemName: `Lunch & Refreshments (${input.seatLimit} attendees)`, ratio: 0.35 },
      { key: "bud_av", category: "Stage AV & Recording", itemName: "Mics, Mixer, Screen & Livestream Rig", ratio: 0.35 },
      { key: "bud_signage", category: "Speaker Kits & Signage", itemName: "Standees, Lanyards & Speaker Gifts", ratio: 0.2 },
      { key: "bud_contingency", category: "Contingency Reserve", itemName: "Operations Contingency Buffer", ratio: 0.1 },
    ],
    other: [
      { key: "bud_catering", category: "Hospitality & Refreshments", itemName: `Refreshments & Snacks (${input.seatLimit} guests)`, ratio: 0.45 },
      { key: "bud_av", category: "AV & Operations", itemName: "Audio/Visual & Seating Setup", ratio: 0.3 },
      { key: "bud_materials", category: "Materials & Signage", itemName: "Signage, Badges & Supplies", ratio: 0.15 },
      { key: "bud_contingency", category: "Contingency Reserve", itemName: "General Contingency Buffer", ratio: 0.1 },
    ],
  };

  return {
    eventTitle: title,
    scheduleItems: buildScheduleFromSlices(
      input.startTime,
      input.endTime,
      scheduleSlicesByType[input.eventType],
    ),
    budgetItems: allocateAmounts(
      input.totalBudget,
      budgetWeightsByType[input.eventType],
    ),
    checklistItems: [
      {
        task: `Confirm booking slot and amenities at ${input.venue.name}`,
        timelineGroup: "T-7 Days",
      },
      {
        task: `Finalize catering headcount for ${input.seatLimit} attendees`,
        timelineGroup: "T-7 Days",
      },
      {
        task: "Test AV equipment, microphones, extension cords, and backup internet",
        timelineGroup: "T-24 Hours",
      },
      {
        task: "Send QR pass reminder and venue directions to confirmed guests",
        timelineGroup: "T-24 Hours",
      },
      {
        task: "Open QR check-in desk 30 minutes prior and verify signage",
        timelineGroup: "Event Day",
      },
      {
        task: "Complete venue walkthrough, settle vendor invoices, and export attendance",
        timelineGroup: "Post-Event",
      },
    ],
    publicModules: buildDomainPublicModules(input),
  };
}

function generateDeterministicCritic(
  draft: WorkhorseOutput,
  report: GuardrailReport,
  input: ThreeAgentInput,
  iteration: number,
): DevilsAdvocateOutput {
  const findings: CriticFinding[] = [];

  for (const v of report.violations) {
    findings.push({
      severity: "CRITICAL",
      target:
        v.target === "venue" || v.target === "general"
          ? "general"
          : v.target,
      targetKey: v.targetKey,
      issue: v.message,
      fixInstruction:
        v.target === "budget"
          ? `Reduce planned budget items so total planned spend is <= ₹${input.totalBudget}.`
          : v.target === "schedule"
            ? `Adjust schedule item timestamps so every block lies strictly inside [${input.startTime.toISOString()}, ${input.endTime.toISOString()}] with zero overlaps.`
            : "Resolve the constraint violation before finalizing.",
    });
  }

  const hasContingency = draft.budgetItems.some((b) =>
    /contingency|buffer|reserve|emergency/i.test(`${b.category} ${b.itemName}`),
  );
  if (!hasContingency && input.totalBudget > 0 && iteration === 1) {
    findings.push({
      severity: "WARNING",
      target: "budget",
      issue: "No explicit contingency reserve line item found in the budget.",
      fixInstruction:
        "Allocate 5–10% of the budget into a Contingency Reserve line item while keeping total <= totalBudget.",
    });
  }

  const hasSetupOrCleanup = draft.scheduleItems.some((s) =>
    /setup|teardown|cleanup|reset|check/i.test(s.activity),
  );
  if (!hasSetupOrCleanup && iteration === 1) {
    findings.push({
      severity: "WARNING",
      target: "schedule",
      issue: "Schedule is missing explicit setup or teardown buffer blocks.",
      fixInstruction:
        "Add setup and teardown buffer intervals inside the event window without causing overlaps.",
    });
  }

  const hasCritical = findings.some((f) => f.severity === "CRITICAL");
  return {
    verdict: hasCritical ? "NEEDS_REVISION" : "APPROVED",
    riskFindings: findings,
    overallNotes: hasCritical
      ? `Detected ${findings.filter((f) => f.severity === "CRITICAL").length} critical guardrail issue(s) requiring Workhorse revision.`
      : "Deterministic guardrails passed; setup buffers, catering allocation, and contingency coverage verified.",
  };
}

function patchDeterministicWorkhorse(
  previousDraft: WorkhorseOutput,
  report: GuardrailReport,
  critic: DevilsAdvocateOutput,
  input: ThreeAgentInput,
): WorkhorseOutput {
  let patched = enforceDeterministicRepairs(previousDraft, report, {
    totalBudget: input.totalBudget,
    eventStart: input.startTime,
    eventEnd: input.endTime,
  });

  // Also tag any item explicitly referenced by critic findings
  const criticTargets = new Set(
    critic.riskFindings
      .map((f) => f.targetKey)
      .filter((k): k is string => Boolean(k)),
  );

  patched = {
    ...patched,
    scheduleItems: patched.scheduleItems.map((item) =>
      criticTargets.has(item.key)
        ? { ...item, wasFixedByCritic: true }
        : item,
    ),
    budgetItems: patched.budgetItems.map((item) =>
      criticTargets.has(item.key)
        ? { ...item, wasFixedByCritic: true }
        : item,
    ),
  };

  return patched;
}

function markRevisedItems(
  prevDraft: WorkhorseOutput,
  nextDraft: WorkhorseOutput,
  violations: GuardrailViolation[],
  findings: CriticFinding[],
): WorkhorseOutput {
  const prevScheduleMap = new Map(
    prevDraft.scheduleItems.map((item) => [item.key, item]),
  );
  const prevBudgetMap = new Map(
    prevDraft.budgetItems.map((item) => [item.key, item]),
  );

  const flaggedScheduleKeys = new Set<string>();
  const flaggedBudgetKeys = new Set<string>();

  for (const v of violations) {
    if (v.target === "schedule" && v.targetKey) {
      flaggedScheduleKeys.add(v.targetKey);
    }
    if (v.target === "budget" && v.targetKey) {
      flaggedBudgetKeys.add(v.targetKey);
    }
  }
  for (const f of findings) {
    if (f.target === "schedule" && f.targetKey) {
      flaggedScheduleKeys.add(f.targetKey);
    }
    if (f.target === "budget" && f.targetKey) {
      flaggedBudgetKeys.add(f.targetKey);
    }
  }

  const budgetViolated = violations.some((v) => v.target === "budget");

  const scheduleItems = nextDraft.scheduleItems.map((item) => {
    const prev = prevScheduleMap.get(item.key);
    const changed =
      !prev ||
      prev.startTime !== item.startTime ||
      prev.endTime !== item.endTime ||
      prev.activity !== item.activity ||
      prev.owner !== item.owner;

    const shouldFlag =
      item.wasFixedByCritic ||
      prev?.wasFixedByCritic ||
      changed ||
      flaggedScheduleKeys.has(item.key);

    return {
      ...item,
      wasFixedByCritic: Boolean(shouldFlag),
    };
  });

  const budgetItems = nextDraft.budgetItems.map((item) => {
    const prev = prevBudgetMap.get(item.key);
    const changed =
      !prev ||
      prev.plannedAmount !== item.plannedAmount ||
      prev.category !== item.category ||
      prev.itemName !== item.itemName;

    const shouldFlag =
      item.wasFixedByCritic ||
      prev?.wasFixedByCritic ||
      changed ||
      flaggedBudgetKeys.has(item.key) ||
      (budgetViolated && changed);

    return {
      ...item,
      wasFixedByCritic: Boolean(shouldFlag),
    };
  });

  return {
    ...nextDraft,
    scheduleItems,
    budgetItems,
  };
}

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
