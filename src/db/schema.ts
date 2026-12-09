import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type DbPublicSection =
  | {
      type: "prize_pool";
      title: string;
      totalPrize: string;
      prizes: Array<{ place: string; reward: string }>;
    }
  | {
      type: "tracks";
      title: string;
      tracks: Array<{ name: string; description: string }>;
    }
  | {
      type: "dress_code";
      title: string;
      code: string;
      notes: string;
    }
  | {
      type: "menu";
      title: string;
      items: Array<{ course: string; details: string }>;
    }
  | {
      type: "prerequisites";
      title: string;
      items: string[];
    }
  | {
      type: "learning_outcomes";
      title: string;
      items: string[];
    }
  | {
      type: "speaker_bio";
      title: string;
      speakers: Array<{ name: string; role: string; bio: string }>;
    }
  | {
      type: "highlights";
      title: string;
      items: Array<{ label: string; value: string }>;
    };

export interface DbCustomQuestion {
  key: string;
  label: string;
  placeholder?: string;
  required: boolean;
}

export interface DbFaqItem {
  question: string;
  answer: string;
}

export interface DbPublicModules {
  tagline: string;
  description: string;
  accentColor: string;
  customQuestions: DbCustomQuestion[];
  faq: DbFaqItem[];
  sections: DbPublicSection[];
}

export interface DbAgentAuditStep {
  agent: "mastermind" | "workhorse" | "guardrails" | "critic";
  iteration: number;
  provider: string;
  model: string;
  fallbackUsed: boolean;
  fallbackReason?: string;
  durationMs: number;
  status: "done" | "warning" | "failed" | "skipped";
  summary: string;
}

export interface DbGuardrailViolation {
  code: string;
  target: "budget" | "schedule" | "capacity" | "venue" | "general";
  targetKey?: string;
  message: string;
  delta?: number;
}

export interface DbCriticFinding {
  severity: "CRITICAL" | "WARNING";
  target: "schedule" | "budget" | "checklist" | "capacity" | "general";
  targetKey?: string;
  issue: string;
  fixInstruction: string;
}

export interface DbAgentAuditLog {
  iterationsRun: number;
  maxIterations: number;
  steps: DbAgentAuditStep[];
  guardrailViolationsBeforeFix: DbGuardrailViolation[];
  guardrailViolationsFinal: DbGuardrailViolation[];
  criticFindings: DbCriticFinding[];
  fixedItemCount: number;
}

export const registrationStatusEnum = pgEnum("registration_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "WAITLIST",
]);

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [uniqueIndex("users_email_uidx").on(table.email)],
);

export const venues = pgTable(
  "venues",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    address: text("address").notNull(),
    capacity: integer("capacity").notNull(),
    amenities: jsonb("amenities").$type<string[]>().default([]).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("venues_user_id_idx").on(table.userId)],
);

export const events = pgTable(
  "events",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    venueId: integer("venue_id")
      .notNull()
      .references(() => venues.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    eventType: text("event_type").notNull(),
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    endTime: timestamp("end_time", { withTimezone: true }).notNull(),
    totalBudget: integer("total_budget").notNull(),
    seatLimit: integer("seat_limit").notNull(),
    requireApproval: boolean("require_approval").default(false).notNull(),
    publicModules: jsonb("public_modules").$type<DbPublicModules>().notNull(),
    agentAuditLog: jsonb("agent_audit_log").$type<DbAgentAuditLog>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("events_slug_uidx").on(table.slug),
    index("events_user_id_idx").on(table.userId),
    index("events_venue_time_idx").on(
      table.venueId,
      table.startTime,
      table.endTime,
    ),
  ],
);

export const scheduleItems = pgTable(
  "schedule_items",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    endTime: timestamp("end_time", { withTimezone: true }).notNull(),
    activity: text("activity").notNull(),
    owner: text("owner").notNull(),
    wasFixedByCritic: boolean("was_fixed_by_critic").default(false).notNull(),
  },
  (table) => [index("schedule_event_id_idx").on(table.eventId)],
);

export const budgetItems = pgTable(
  "budget_items",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    itemName: text("item_name").notNull(),
    plannedAmount: integer("planned_amount").notNull(),
    actualSpent: integer("actual_spent").default(0).notNull(),
    wasFixedByCritic: boolean("was_fixed_by_critic").default(false).notNull(),
  },
  (table) => [index("budget_event_id_idx").on(table.eventId)],
);

export const checklistItems = pgTable(
  "checklist_items",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    task: text("task").notNull(),
    timelineGroup: text("timeline_group").notNull(),
    isCompleted: boolean("is_completed").default(false).notNull(),
  },
  (table) => [index("checklist_event_id_idx").on(table.eventId)],
);

export const registrations = pgTable(
  "registrations",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    guestName: text("guest_name").notNull(),
    guestEmail: text("guest_email").notNull(),
    customAnswers: jsonb("custom_answers")
      .$type<Record<string, string>>()
      .default({})
      .notNull(),
    status: registrationStatusEnum("status").default("PENDING").notNull(),
    ticketCode: text("ticket_code").notNull(),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("registrations_ticket_code_uidx").on(table.ticketCode),
    index("registrations_event_status_idx").on(table.eventId, table.status),
    uniqueIndex("registrations_event_email_uidx").on(
      table.eventId,
      table.guestEmail,
    ),
  ],
);

export const usersRelations = relations(users, ({ many }) => ({
  venues: many(venues),
  events: many(events),
}));

export const venuesRelations = relations(venues, ({ one, many }) => ({
  user: one(users, {
    fields: [venues.userId],
    references: [users.id],
  }),
  events: many(events),
}));

export const eventsRelations = relations(events, ({ one, many }) => ({
  user: one(users, {
    fields: [events.userId],
    references: [users.id],
  }),
  venue: one(venues, {
    fields: [events.venueId],
    references: [venues.id],
  }),
  scheduleItems: many(scheduleItems),
  budgetItems: many(budgetItems),
  checklistItems: many(checklistItems),
  registrations: many(registrations),
}));

export const scheduleItemsRelations = relations(scheduleItems, ({ one }) => ({
  event: one(events, {
    fields: [scheduleItems.eventId],
    references: [events.id],
  }),
}));

export const budgetItemsRelations = relations(budgetItems, ({ one }) => ({
  event: one(events, {
    fields: [budgetItems.eventId],
    references: [events.id],
  }),
}));

export const checklistItemsRelations = relations(checklistItems, ({ one }) => ({
  event: one(events, {
    fields: [checklistItems.eventId],
    references: [events.id],
  }),
}));

export const registrationsRelations = relations(registrations, ({ one }) => ({
  event: one(events, {
    fields: [registrations.eventId],
    references: [events.id],
  }),
}));
