import type { EventType } from "@/lib/schemas";

export interface DemoEventPreset {
  id: "college-ai-hackathon" | "birthday-party-50" | "one-day-web-workshop";
  label: string;
  title: string;
  eventType: EventType;
  totalBudget: number;
  seatLimit: number;
  requireApproval: boolean;
  prompt: string;
  recommendedVenueHint: string;
  startOffsetDays: number;
  startHourLocal: number;
  durationHours: number;
}

export const DEMO_EVENT_PRESETS: readonly DemoEventPreset[] = [
  {
    id: "college-ai-hackathon",
    label: "College AI Hackathon",
    title: "College AI Hackathon",
    eventType: "hackathon",
    totalBudget: 75_000,
    seatLimit: 120,
    requireApproval: true,
    prompt:
      "Organize a 12-hour College AI Hackathon for 120 student builders across 3 tracks (Agentic AI, Campus Productivity, Open Innovation). Include opening kickoff, mentor office hours, lunch and evening snacks, live 3-minute judging demos, cash prizes, swag kits, power/Wi-Fi backup, and setup/cleanup buffers within a ₹75,000 total budget.",
    recommendedVenueHint: "Main Innovation Auditorium",
    startOffsetDays: 7,
    startHourLocal: 9,
    durationHours: 12,
  },
  {
    id: "birthday-party-50",
    label: "50-Guest Birthday Party",
    title: "50-Guest Birthday Party",
    eventType: "party",
    totalBudget: 45_000,
    seatLimit: 50,
    requireApproval: false,
    prompt:
      "Plan a lively 5-hour 50-Guest Birthday Party evening celebration with welcome mocktails, curated multi-course dinner menu, custom birthday cake, live DJ & sound system, floral/balloon decor, candid photography, smart-casual dress code, and setup/teardown buffers within ₹45,000.",
    recommendedVenueHint: "Skyline Rooftop Lounge",
    startOffsetDays: 10,
    startHourLocal: 18,
    durationHours: 5,
  },
  {
    id: "one-day-web-workshop",
    label: "1-Day Web Workshop",
    title: "1-Day Web Workshop",
    eventType: "workshop",
    totalBudget: 30_000,
    seatLimit: 45,
    requireApproval: false,
    prompt:
      "Design a hands-on 1-Day Web Workshop on Next.js, TypeScript, and Applied AI for 45 attendees. Include lab power/projector setup, morning coffee break, two guided coding sessions, networking lunch, capstone project demos, printed completion certificates, and teardown buffer within ₹30,000.",
    recommendedVenueHint: "Lab 302 Workshop Studio",
    startOffsetDays: 14,
    startHourLocal: 9,
    durationHours: 8,
  },
] as const;

export function getPresetTimeWindow(
  preset: DemoEventPreset,
  referenceNow: Date = new Date(),
): { startTime: string; endTime: string } {
  const start = new Date(referenceNow.getTime());
  start.setDate(start.getDate() + preset.startOffsetDays);
  start.setHours(preset.startHourLocal, 0, 0, 0);

  const end = new Date(
    start.getTime() + preset.durationHours * 60 * 60 * 1000,
  );

  return {
    startTime: start.toISOString(),
    endTime: end.toISOString(),
  };
}
