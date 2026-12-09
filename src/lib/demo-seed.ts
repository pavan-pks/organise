import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb, type Database } from "@/db";
import {
  budgetItems,
  checklistItems,
  events,
  registrations,
  scheduleItems,
  users,
  venues,
  type DbAgentAuditLog,
  type DbPublicModules,
} from "@/db/schema";
import { hashPassword } from "@/lib/auth-session";

export const DEMO_ORGANIZER_EMAIL = "demo@organise.app";
export const DEMO_ORGANIZER_NAME = "Demo Organizer";

export interface DemoSeedResult {
  user: typeof users.$inferSelect;
  venues: Array<typeof venues.$inferSelect>;
  starterEvent: typeof events.$inferSelect | null;
}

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

async function ensureDemoUser(db: Database): Promise<typeof users.$inferSelect> {
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.email, DEMO_ORGANIZER_EMAIL))
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  try {
    const inserted = await db
      .insert(users)
      .values({
        name: DEMO_ORGANIZER_NAME,
        email: DEMO_ORGANIZER_EMAIL,
        passwordHash: hashPassword("demo-organise-2026"),
      })
      .onConflictDoNothing({ target: users.email })
      .returning();

    if (inserted[0]) {
      return inserted[0];
    }
  } catch (error) {
    if (getPgErrorCode(error) !== "23505") {
      throw error;
    }
  }

  const refetched = await db
    .select()
    .from(users)
    .where(eq(users.email, DEMO_ORGANIZER_EMAIL))
    .limit(1);

  if (!refetched[0]) {
    throw new Error("Failed to resolve demo organizer account.");
  }

  return refetched[0];
}

function buildStarterEventWindow(): { startTime: Date; endTime: Date } {
  const now = new Date();
  const futureUtc = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 14,
      3,
      30,
      0,
      0,
    ),
  );
  // 03:30 UTC == 09:00 IST, 12:30 UTC == 18:00 IST (9-hour single-day summit)
  const endUtc = new Date(futureUtc.getTime() + 9 * 60 * 60 * 1000);
  return { startTime: futureUtc, endTime: endUtc };
}

function buildStarterPublicModules(): DbPublicModules {
  return {
    tagline:
      "A full-day hands-on summit for founders, engineers, and AI builders shipping production systems.",
    description:
      "Join 180 builders for technical deep-dives, live architecture teardowns, founder lightning talks, and curated networking in Bengaluru.",
    accentColor: "#2563eb",
    customQuestions: [
      {
        key: "role",
        label: "Current Role or Focus",
        placeholder: "e.g., Full-Stack Engineer, AI Researcher, Founder",
        required: true,
      },
      {
        key: "dietary",
        label: "Dietary Preferences",
        placeholder: "Veg / Non-Veg / Vegan / Jain",
        required: false,
      },
    ],
    faq: [
      {
        question: "Do I need to bring a laptop?",
        answer:
          "Yes, the afternoon builder labs include live coding sessions. High-speed Wi-Fi and power strips are available at every row.",
      },
      {
        question: "Are meals and refreshments included?",
        answer:
          "Morning coffee, buffet lunch, and evening high-tea are included with your confirmed pass.",
      },
    ],
    sections: [
      {
        type: "highlights",
        title: "Summit Highlights",
        items: [
          { label: "Format", value: "Single-Day Intensive" },
          { label: "Tracks", value: "Agents, Infra & Applied UX" },
          { label: "Capacity", value: "180 Curated Builders" },
        ],
      },
      {
        type: "tracks",
        title: "Session Tracks",
        tracks: [
          {
            name: "Multi-Agent Systems",
            description:
              "Deterministic guardrails, structured outputs, and production fallback loops.",
          },
          {
            name: "Latency & Cost Engineering",
            description:
              "Model routing, streaming UX, and caching strategies for real-time apps.",
          },
        ],
      },
      {
        type: "speaker_bio",
        title: "Featured Speakers",
        speakers: [
          {
            name: "Ananya Rao",
            role: "Principal AI Architect",
            bio: "Leads distributed inference and agent reliability platforms serving millions of daily requests.",
          },
          {
            name: "Rohan Deshmukh",
            role: "Staff Systems Engineer",
            bio: "Builds high-concurrency Postgres and serverless workflows for developer tools.",
          },
        ],
      },
    ],
  };
}

function buildStarterAuditLog(): DbAgentAuditLog {
  return {
    iterationsRun: 2,
    maxIterations: 2,
    steps: [
      {
        agent: "mastermind",
        iteration: 1,
        provider: "groq",
        model: "qwen/qwen3.8-27b",
        fallbackUsed: false,
        durationMs: 920,
        status: "done",
        summary:
          "Established ₹1,20,000 budget ceiling across AV, catering, stage ops, and contingency.",
      },
      {
        agent: "workhorse",
        iteration: 1,
        provider: "gemini",
        model: "gemini-3.8-flash",
        fallbackUsed: false,
        durationMs: 1340,
        status: "done",
        summary:
          "Generated 6-block run-of-show, 5 budget lines, 6 countdown tasks, and public microsite modules.",
      },
      {
        agent: "guardrails",
        iteration: 1,
        provider: "deterministic",
        model: "ts-guardrails-v1",
        fallbackUsed: false,
        durationMs: 4,
        status: "warning",
        summary:
          "Detected missing setup buffer before keynote and flagged ₹5,000 buffer allocation.",
      },
      {
        agent: "critic",
        iteration: 1,
        provider: "groq",
        model: "openai/gpt-oss-120b",
        fallbackUsed: false,
        durationMs: 780,
        status: "warning",
        summary:
          "Requested explicit AV soundcheck slot and dedicated contingency line item.",
      },
      {
        agent: "workhorse",
        iteration: 2,
        provider: "gemini",
        model: "gemini-3.8-flash",
        fallbackUsed: false,
        durationMs: 890,
        status: "done",
        summary:
          "Added 45-minute setup/soundcheck block and ₹10,000 emergency AV contingency within budget cap.",
      },
      {
        agent: "guardrails",
        iteration: 2,
        provider: "deterministic",
        model: "ts-guardrails-v1",
        fallbackUsed: false,
        durationMs: 3,
        status: "done",
        summary:
          "All deterministic checks passed: ₹1,15,000 <= ₹1,20,000, zero overlaps, 180 <= 250 capacity.",
      },
      {
        agent: "critic",
        iteration: 2,
        provider: "groq",
        model: "openai/gpt-oss-120b",
        fallbackUsed: false,
        durationMs: 610,
        status: "done",
        summary: "APPROVED — Buffers, catering ratio, and contingency verified.",
      },
    ],
    guardrailViolationsBeforeFix: [
      {
        code: "MISSING_SETUP_BUFFER",
        target: "schedule",
        targetKey: "setup-soundcheck",
        message: "Keynote started at venue open without dedicated AV soundcheck.",
      },
    ],
    guardrailViolationsFinal: [],
    criticFindings: [
      {
        severity: "WARNING",
        target: "budget",
        targetKey: "contingency-av",
        issue: "No contingency line allocated for backup mics or livestream failover.",
        fixInstruction:
          "Reserve ₹10,000 under Contingency & Emergency AV Backup while staying under ₹1,20,000.",
      },
    ],
    fixedItemCount: 2,
  };
}

export async function ensureDemoOrganizerSeeded(
  dbArg?: Database,
): Promise<DemoSeedResult> {
  const db = dbArg ?? getDb();
  const user = await ensureDemoUser(db);

  let userVenues = await db
    .select()
    .from(venues)
    .where(eq(venues.userId, user.id));

  if (userVenues.length === 0) {
    const insertedVenues = await db
      .insert(venues)
      .values([
        {
          userId: user.id,
          name: "Main Innovation Auditorium",
          address: "Block A, Tech Park Campus, Bengaluru",
          capacity: 250,
          amenities: [
            "4K Laser Projector",
            "Dual Stage Wireless Mics",
            "Livestream Rig",
            "Fiber Wi-Fi",
            "Green Room",
          ],
        },
        {
          userId: user.id,
          name: "Skyline Rooftop Lounge",
          address: "Level 12, Meridian Tower, Bengaluru",
          capacity: 80,
          amenities: [
            "Ambient Lighting",
            "DJ Console",
            "Catering Prep Bar",
            "Acoustic Panels",
          ],
        },
        {
          userId: user.id,
          name: "Lab 302 Workshop Studio",
          address: "3rd Floor, Makers Wing, Bengaluru",
          capacity: 60,
          amenities: [
            "60 Power Outlets",
            "Dual Whiteboards",
            "High-Speed Wi-Fi",
            "Mentor Pods",
          ],
        },
      ])
      .returning();

    userVenues = insertedVenues;
  }

  const existingEvents = await db
    .select()
    .from(events)
    .where(eq(events.userId, user.id));

  if (existingEvents.length > 0) {
    return {
      user,
      venues: userVenues,
      starterEvent: existingEvents[0],
    };
  }

  const primaryVenue =
    userVenues.find((v) => v.name === "Main Innovation Auditorium") ??
    userVenues[0];

  if (!primaryVenue) {
    return {
      user,
      venues: userVenues,
      starterEvent: null,
    };
  }

  const { startTime, endTime } = buildStarterEventWindow();
  const baseMs = startTime.getTime();
  const hour = 60 * 60 * 1000;
  const min = 60 * 1000;

  let starterEvent: typeof events.$inferSelect | null = null;
  const preferredSlug = `ai-builders-summit-${user.id}`;

  try {
    const inserted = await db
      .insert(events)
      .values({
        userId: user.id,
        venueId: primaryVenue.id,
        slug: preferredSlug,
        title: "AI Builders Summit 2026",
        eventType: "conference",
        startTime,
        endTime,
        totalBudget: 120000,
        seatLimit: Math.min(180, primaryVenue.capacity),
        requireApproval: true,
        publicModules: buildStarterPublicModules(),
        agentAuditLog: buildStarterAuditLog(),
      })
      .onConflictDoNothing({ target: events.slug })
      .returning();

    starterEvent = inserted[0] ?? null;
  } catch (error) {
    if (getPgErrorCode(error) !== "23505") {
      throw error;
    }
  }

  if (!starterEvent) {
    const refetchedEvents = await db
      .select()
      .from(events)
      .where(eq(events.userId, user.id))
      .limit(1);

    if (refetchedEvents[0]) {
      return {
        user,
        venues: userVenues,
        starterEvent: refetchedEvents[0],
      };
    }

    const fallbackInserted = await db
      .insert(events)
      .values({
        userId: user.id,
        venueId: primaryVenue.id,
        slug: `ai-builders-summit-${nanoid(6).toLowerCase()}`,
        title: "AI Builders Summit 2026",
        eventType: "conference",
        startTime,
        endTime,
        totalBudget: 120000,
        seatLimit: Math.min(180, primaryVenue.capacity),
        requireApproval: true,
        publicModules: buildStarterPublicModules(),
        agentAuditLog: buildStarterAuditLog(),
      })
      .returning();

    starterEvent = fallbackInserted[0] ?? null;
  }

  if (!starterEvent) {
    return {
      user,
      venues: userVenues,
      starterEvent: null,
    };
  }

  await db.insert(scheduleItems).values([
    {
      eventId: starterEvent.id,
      startTime: new Date(baseMs),
      endTime: new Date(baseMs + 45 * min),
      activity: "AV Soundcheck, Stage Calibration & Check-In Desk Setup",
      owner: "Production Lead",
      wasFixedByCritic: true,
    },
    {
      eventId: starterEvent.id,
      startTime: new Date(baseMs + 45 * min),
      endTime: new Date(baseMs + 90 * min),
      activity: "Guest Check-In, Badge Pickup & Morning Coffee",
      owner: "Hospitality Team",
      wasFixedByCritic: false,
    },
    {
      eventId: starterEvent.id,
      startTime: new Date(baseMs + 90 * min),
      endTime: new Date(baseMs + 3 * hour),
      activity: "Opening Keynote: Deterministic Guardrails for AI Agents",
      owner: "Ananya Rao",
      wasFixedByCritic: false,
    },
    {
      eventId: starterEvent.id,
      startTime: new Date(baseMs + 3 * hour),
      endTime: new Date(baseMs + 4.5 * hour),
      activity: "Buffet Lunch & Builder Networking Tables",
      owner: "Catering Lead",
      wasFixedByCritic: false,
    },
    {
      eventId: starterEvent.id,
      startTime: new Date(baseMs + 4.5 * hour),
      endTime: new Date(baseMs + 7.5 * hour),
      activity: "Deep-Dive Labs: High-Concurrency Postgres & Agent Routing",
      owner: "Rohan Deshmukh",
      wasFixedByCritic: false,
    },
    {
      eventId: starterEvent.id,
      startTime: new Date(baseMs + 7.5 * hour),
      endTime: new Date(baseMs + 9 * hour),
      activity: "Lightning Demos, Closing Remarks & Stage Teardown",
      owner: "Program Chair",
      wasFixedByCritic: false,
    },
  ]);

  await db.insert(budgetItems).values([
    {
      eventId: starterEvent.id,
      category: "Catering",
      itemName: "Full-Day Coffee, Lunch & High-Tea (180 Guests)",
      plannedAmount: 54000,
      actualSpent: 52000,
      wasFixedByCritic: false,
    },
    {
      eventId: starterEvent.id,
      category: "AV & Production",
      itemName: "Stage Lighting, Wireless Mics & Recording Crew",
      plannedAmount: 28000,
      actualSpent: 28000,
      wasFixedByCritic: false,
    },
    {
      eventId: starterEvent.id,
      category: "Signage & Badges",
      itemName: "QR Lanyards, Wayfinding Standees & Stage Backdrop",
      plannedAmount: 13000,
      actualSpent: 11500,
      wasFixedByCritic: false,
    },
    {
      eventId: starterEvent.id,
      category: "Speaker Hospitality",
      itemName: "Speaker Travel & Green Room Refreshments",
      plannedAmount: 10000,
      actualSpent: 0,
      wasFixedByCritic: false,
    },
    {
      eventId: starterEvent.id,
      category: "Contingency",
      itemName: "Emergency AV Backup & Buffer Reserve",
      plannedAmount: 10000,
      actualSpent: 0,
      wasFixedByCritic: true,
    },
  ]);

  await db.insert(checklistItems).values([
    {
      eventId: starterEvent.id,
      task: "Confirm auditorium AV test slot and backup HDMI/USB-C adapters",
      timelineGroup: "T-7 Days",
      isCompleted: true,
    },
    {
      eventId: starterEvent.id,
      task: "Finalize catering headcount and dietary split from RSVPs",
      timelineGroup: "T-7 Days",
      isCompleted: true,
    },
    {
      eventId: starterEvent.id,
      task: "Print QR check-in desk signage and test ticket scanner flow",
      timelineGroup: "T-24 Hours",
      isCompleted: false,
    },
    {
      eventId: starterEvent.id,
      task: "Send final schedule & venue directions to approved attendees",
      timelineGroup: "T-24 Hours",
      isCompleted: false,
    },
    {
      eventId: starterEvent.id,
      task: "Run 09:00 AM wireless mic & livestream failover check",
      timelineGroup: "Event Day",
      isCompleted: false,
    },
    {
      eventId: starterEvent.id,
      task: "Reconcile vendor invoices against actual budget spend",
      timelineGroup: "Post-Event",
      isCompleted: false,
    },
  ]);

  await db
    .insert(registrations)
    .values([
      {
        eventId: starterEvent.id,
        guestName: "Meera Krishnan",
        guestEmail: "meera.krishnan@example.com",
        customAnswers: { role: "AI Systems Engineer", dietary: "Veg" },
        status: "APPROVED",
        ticketCode: `ORG-DEMO${starterEvent.id}A1`,
      },
      {
        eventId: starterEvent.id,
        guestName: "Kabir Malhotra",
        guestEmail: "kabir.malhotra@example.com",
        customAnswers: { role: "Staff Backend Engineer", dietary: "Non-Veg" },
        status: "APPROVED",
        ticketCode: `ORG-DEMO${starterEvent.id}A2`,
      },
      {
        eventId: starterEvent.id,
        guestName: "Divya Menon",
        guestEmail: "divya.menon@example.com",
        customAnswers: { role: "Product Founder", dietary: "Veg" },
        status: "PENDING",
        ticketCode: `ORG-DEMO${starterEvent.id}P1`,
      },
      {
        eventId: starterEvent.id,
        guestName: "Arjun Verma",
        guestEmail: "arjun.verma@example.com",
        customAnswers: { role: "ML Researcher", dietary: "Vegan" },
        status: "PENDING",
        ticketCode: `ORG-DEMO${starterEvent.id}P2`,
      },
    ])
    .onConflictDoNothing();

  return {
    user,
    venues: userVenues,
    starterEvent,
  };
}
